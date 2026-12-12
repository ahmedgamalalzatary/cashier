//! Printing without the browser's print window. A receipt goes straight to
//! the PC's default printer; an A4 document opens only the Windows printer
//! picker, because the default printer is the receipt printer.
//!
//! A receipt is printed as a picture: WebView2 saves the page as a PDF (its
//! layout is exact), Windows' own PDF reader turns it into an image as wide as
//! the printer's printable area, and the image goes to the printer through GDI.
//! Sending the page to a thermal printer through WebView2's own printing moved
//! the receipt about 1cm to the side, which cut off its left edge.

/// Receipt paper: anything outside this is a measuring mistake, not a receipt.
const MIN_WIDTH_MM: f64 = 40.0;
const MAX_WIDTH_MM: f64 = 120.0;
const MIN_HEIGHT_MM: f64 = 20.0;
// A DEVMODE paper length is an i16 in tenths of a millimetre, so the driver
// cannot describe anything longer and would silently clamp the page.
const MAX_HEIGHT_MM: f64 = 3276.7;
const MM_PER_INCH: f64 = 25.4;

/// WebView2 takes the page size in inches.
fn page_inches(width_mm: f64, height_mm: f64) -> Result<(f64, f64), String> {
    if !(MIN_WIDTH_MM..=MAX_WIDTH_MM).contains(&width_mm)
        || !(MIN_HEIGHT_MM..=MAX_HEIGHT_MM).contains(&height_mm)
    {
        return Err(format!("مقاس الإيصال غير صالح: {width_mm}×{height_mm} مم"));
    }
    Ok((width_mm / MM_PER_INCH, height_mm / MM_PER_INCH))
}

/// Windows paper sizes are in tenths of a millimetre.
#[cfg_attr(not(windows), allow(dead_code))]
fn paper_tenths_mm(mm: f64) -> i16 {
    (mm * 10.0).round().clamp(1.0, f64::from(i16::MAX)) as i16
}

/// How many printer dots cover a length, rounded up so nothing is lost.
#[cfg_attr(not(windows), allow(dead_code))]
fn dots_for_mm(mm: f64, dots_per_inch: i32) -> i32 {
    (mm / MM_PER_INCH * f64::from(dots_per_inch)).ceil() as i32
}

/// The image's height in device dots. Width fixes the scale, but a printer
/// whose X and Y resolutions differ needs more (or fewer) vertical dots to
/// keep the same paper height.
#[cfg_attr(not(windows), allow(dead_code))]
fn height_dots(
    image_width: i32,
    image_height: i32,
    width_dots: i32,
    dpi_x: i32,
    dpi_y: i32,
) -> i32 {
    if image_width <= 0 || dpi_x <= 0 {
        return width_dots.max(1);
    }
    let dots = f64::from(width_dots)
        * f64::from(image_height)
        / f64::from(image_width)
        * f64::from(dpi_y.max(1))
        / f64::from(dpi_x);
    (dots.round() as i32).max(1)
}

/// What the cashier reads when the printer did not take the receipt.
#[derive(Debug, PartialEq, Eq)]
enum PrintOutcome {
    Printed,
    PrinterUnavailable,
    Failed,
}

fn outcome_message(outcome: PrintOutcome) -> Result<(), String> {
    match outcome {
        PrintOutcome::Printed => Ok(()),
        PrintOutcome::PrinterUnavailable => {
            Err("الطابعة غير متصلة أو غير مضبوطة كطابعة افتراضية".to_string())
        }
        PrintOutcome::Failed => Err("تعذرت الطباعة".to_string()),
    }
}

/// Prints the page as it is now (the receipt the screen just put up for
/// printing) on the default printer, sized to the measured receipt. Resolves
/// once the printer has taken the job, so the screen can put up the next one.
#[tauri::command]
pub async fn print_receipt(
    webview: tauri::Webview,
    width_mm: f64,
    height_mm: f64,
) -> Result<(), String> {
    page_inches(width_mm, height_mm)?;
    let (sender, mut receiver) = tauri::async_runtime::channel::<Result<(), String>>(1);
    webview
        .with_webview(move |platform| {
            if let Err(error) =
                native::print_as_image(&platform, width_mm, height_mm, sender.clone())
            {
                let _ = sender.try_send(Err(error));
            }
        })
        .map_err(|error| error.to_string())?;
    receiver
        .recv()
        .await
        .unwrap_or_else(|| outcome_message(PrintOutcome::Failed))
}

/// Opens only the Windows printer picker (no browser print preview). Async on
/// purpose: a plain command runs on the main thread, which `with_webview`
/// needs, so waiting there would freeze the app.
#[tauri::command]
pub async fn print_dialog(webview: tauri::Webview) -> Result<(), String> {
    let (sender, mut receiver) = tauri::async_runtime::channel::<Result<(), String>>(1);
    webview
        .with_webview(move |platform| {
            let _ = sender.try_send(native::show_system_dialog(&platform));
        })
        .map_err(|error| error.to_string())?;
    receiver
        .recv()
        .await
        .unwrap_or_else(|| outcome_message(PrintOutcome::Failed))
}

#[cfg(windows)]
mod native {
    use super::{PrintOutcome, dots_for_mm, height_dots, outcome_message, page_inches, paper_tenths_mm};
    use std::path::Path;
    use std::sync::atomic::{AtomicU64, Ordering};
    use tauri::webview::PlatformWebview;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
        ICoreWebView2, ICoreWebView2_2, ICoreWebView2_7, ICoreWebView2_16,
        ICoreWebView2Environment6,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{HSTRING, Interface};

    type Reply = tauri::async_runtime::Sender<Result<(), String>>;

    static NEXT_FILE: AtomicU64 = AtomicU64::new(0);

    fn core_webview(platform: &PlatformWebview) -> Result<ICoreWebView2, String> {
        // SAFETY: called on the webview's own thread inside `with_webview`.
        unsafe { platform.controller().CoreWebView2() }.map_err(|error| error.to_string())
    }

    pub fn print_as_image(
        platform: &PlatformWebview,
        width_mm: f64,
        height_mm: f64,
        reply: Reply,
    ) -> Result<(), String> {
        let (width_inches, height_inches) = page_inches(width_mm, height_mm)?;
        let webview = core_webview(platform)?;
        let to_pdf: ICoreWebView2_7 = webview.cast().map_err(|_| {
            "نسخة WebView2 على هذا الجهاز قديمة ولا تدعم الطباعة المباشرة".to_string()
        })?;
        let pdf = std::env::temp_dir().join(format!(
            "cashier-receipt-{}-{}.pdf",
            std::process::id(),
            NEXT_FILE.fetch_add(1, Ordering::Relaxed)
        ));
        // SAFETY: COM calls on the webview's own thread with live interfaces.
        unsafe {
            let environment: ICoreWebView2Environment6 = webview
                .cast::<ICoreWebView2_2>()
                .and_then(|webview| webview.Environment())
                .and_then(|environment| environment.cast())
                .map_err(|error| error.to_string())?;
            let settings = environment
                .CreatePrintSettings()
                .map_err(|error| error.to_string())?;
            settings
                .SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)
                .and_then(|_| settings.SetPageWidth(width_inches))
                .and_then(|_| settings.SetPageHeight(height_inches))
                .and_then(|_| settings.SetMarginTop(0.0))
                .and_then(|_| settings.SetMarginBottom(0.0))
                .and_then(|_| settings.SetMarginLeft(0.0))
                .and_then(|_| settings.SetMarginRight(0.0))
                .and_then(|_| settings.SetScaleFactor(1.0))
                .and_then(|_| settings.SetShouldPrintBackgrounds(true))
                .and_then(|_| settings.SetShouldPrintHeaderAndFooter(false))
                .map_err(|error| error.to_string())?;
            let saved = pdf.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
                if result.is_err() || !ok {
                    let _ = std::fs::remove_file(&saved);
                    let _ = reply.try_send(outcome_message(PrintOutcome::Failed));
                    return Ok(());
                }
                // Reading the PDF and printing waits on Windows; not on the
                // webview's thread, which must stay free for the screen.
                std::thread::spawn(move || {
                    let printed = image::print_pdf(&saved, width_mm, height_mm);
                    let _ = std::fs::remove_file(&saved);
                    let _ = reply.try_send(printed);
                });
                Ok(())
            }));
            to_pdf
                .PrintToPdf(&HSTRING::from(pdf.as_os_str()), &settings, &handler)
                .map_err(|error| error.to_string())
        }
    }

    pub fn show_system_dialog(platform: &PlatformWebview) -> Result<(), String> {
        let printing: ICoreWebView2_16 = core_webview(platform)?
            .cast()
            .map_err(|_| "نسخة WebView2 على هذا الجهاز قديمة ولا تدعم الطباعة".to_string())?;
        // SAFETY: COM call on the webview's own thread with a live interface.
        unsafe { printing.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM) }
            .map_err(|error| error.to_string())
    }

    /// The PDF → image → printer half, on a worker thread.
    mod image {
        use super::{Path, PrintOutcome, dots_for_mm, height_dots, outcome_message, paper_tenths_mm};
        use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
        use windows::Graphics::Imaging::{
            BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform,
            ColorManagementMode, ExifOrientationMode,
        };
        use windows::Storage::StorageFile;
        use windows::Storage::Streams::InMemoryRandomAccessStream;
        use windows::UI::Color;
        use windows_core::HSTRING;
        use windows_sys::Win32::Graphics::Gdi::{
            BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateDCW, DEVMODEW, DIB_RGB_COLORS,
            DM_PAPERLENGTH, DM_PAPERSIZE, DM_PAPERWIDTH, DeleteDC, GetDeviceCaps, HDC, HORZRES,
            LOGPIXELSX, LOGPIXELSY, SRCCOPY, StretchDIBits,
        };
        use windows_sys::Win32::Graphics::Printing::{
            ClosePrinter, DocumentPropertiesW, GetDefaultPrinterW, OpenPrinterW, PRINTER_HANDLE,
        };
        use windows_sys::Win32::Storage::Xps::{DOCINFOW, EndDoc, EndPage, StartDocW, StartPage};
        use windows_sys::Win32::System::Com::{
            COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize,
        };

        /// DocumentPropertiesW modes (wingdi.h).
        const DM_IN_BUFFER: u32 = 8;
        const DM_OUT_BUFFER: u32 = 2;
        /// A paper size the caller gives in width and length (wingdi.h).
        const DMPAPER_USER: i16 = 256;

        fn unavailable() -> String {
            outcome_message(PrintOutcome::PrinterUnavailable).unwrap_err()
        }

        fn failed(step: &str, error: impl std::fmt::Display) -> String {
            log::error!("receipt print: {step}: {error}");
            outcome_message(PrintOutcome::Failed).unwrap_err()
        }

        pub fn print_pdf(pdf: &Path, width_mm: f64, height_mm: f64) -> Result<(), String> {
            // SAFETY: plain COM start-up for this worker thread, undone below.
            let started = unsafe { CoInitializeEx(std::ptr::null(), COINIT_MULTITHREADED as u32) };
            let printed = print_on_this_thread(pdf, width_mm, height_mm);
            if started >= 0 {
                // SAFETY: pairs the successful CoInitializeEx above.
                unsafe { CoUninitialize() };
            }
            printed
        }

        fn print_on_this_thread(pdf: &Path, width_mm: f64, height_mm: f64) -> Result<(), String> {
            let printer = Printer::open_default(width_mm, height_mm)?;
            let document = StorageFile::GetFileFromPathAsync(&HSTRING::from(pdf.as_os_str()))
                .and_then(|file| file.join())
                .and_then(|file| PdfDocument::LoadFromFileAsync(&file))
                .and_then(|document| document.join())
                .map_err(|error| failed("open pdf", error))?;
            let pages = document
                .PageCount()
                .map_err(|error| failed("pages", error))?;
            let mut images = Vec::new();
            for index in 0..pages {
                images.push(
                    render_page(&document, index, printer.width_dots)
                        .map_err(|error| failed("render", error))?,
                );
            }
            printer.print(&images)
        }

        /// One PDF page as top-down BGRA pixels, `width` dots wide.
        struct PageImage {
            width: i32,
            height: i32,
            pixels: Vec<u8>,
        }

        fn render_page(
            document: &PdfDocument,
            index: u32,
            width: i32,
        ) -> windows_core::Result<PageImage> {
            let page = document.GetPage(index)?;
            let options = PdfPageRenderOptions::new()?;
            options.SetDestinationWidth(width as u32)?;
            options.SetBackgroundColor(Color {
                A: 255,
                R: 255,
                G: 255,
                B: 255,
            })?;
            let stream = InMemoryRandomAccessStream::new()?;
            page.RenderWithOptionsToStreamAsync(&stream, &options)?
                .join()?;
            let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
            let pixels = decoder
                .GetPixelDataTransformedAsync(
                    BitmapPixelFormat::Bgra8,
                    BitmapAlphaMode::Ignore,
                    &BitmapTransform::new()?,
                    ExifOrientationMode::IgnoreExifOrientation,
                    ColorManagementMode::DoNotColorManage,
                )?
                .join()?
                .DetachPixelData()?;
            Ok(PageImage {
                width: decoder.PixelWidth()? as i32,
                height: decoder.PixelHeight()? as i32,
                pixels: pixels.to_vec(),
            })
        }

        /// The default printer, set to the receipt's paper size.
        struct Printer {
            dc: HDC,
            width_dots: i32,
            dpi_x: i32,
            dpi_y: i32,
        }

        impl Printer {
            fn open_default(width_mm: f64, height_mm: f64) -> Result<Self, String> {
                let name = default_printer_name().ok_or_else(unavailable)?;
                let mode = receipt_mode(&name, width_mm, height_mm)?;
                // SAFETY: `name` is NUL-terminated and `mode` is a full DEVMODEW
                // buffer from the driver; both outlive the call.
                let dc = unsafe {
                    CreateDCW(
                        windows_sys::w!("WINSPOOL"),
                        name.as_ptr(),
                        std::ptr::null(),
                        mode.as_ptr().cast::<DEVMODEW>(),
                    )
                };
                if dc.is_null() {
                    return Err(unavailable());
                }
                // SAFETY: a live printer DC.
                let (printable, dpi_x, dpi_y) = unsafe {
                    (
                        GetDeviceCaps(dc, HORZRES as i32),
                        GetDeviceCaps(dc, LOGPIXELSX as i32),
                        GetDeviceCaps(dc, LOGPIXELSY as i32),
                    )
                };
                // The printable width the driver reports, never wider than the
                // receipt asked for (a wider image would only be cut).
                let width_dots = printable.min(dots_for_mm(width_mm, dpi_x)).max(1);
                Ok(Self {
                    dc,
                    width_dots,
                    dpi_x,
                    dpi_y,
                })
            }

            fn print(&self, images: &[PageImage]) -> Result<(), String> {
                let title: Vec<u16> = "Cashier receipt\0".encode_utf16().collect();
                let info = DOCINFOW {
                    cbSize: std::mem::size_of::<DOCINFOW>() as i32,
                    lpszDocName: title.as_ptr(),
                    lpszOutput: std::ptr::null(),
                    lpszDatatype: std::ptr::null(),
                    fwType: 0,
                };
                // SAFETY: a live printer DC and a DOCINFOW that outlives the call.
                if unsafe { StartDocW(self.dc, &info) } <= 0 {
                    return Err(unavailable());
                }
                for image in images {
                    // SAFETY: between StartDocW and EndDoc on a live DC; the
                    // pixels are `width × height` BGRA rows, top row first.
                    let drawn = unsafe {
                        if StartPage(self.dc) <= 0 {
                            EndDoc(self.dc);
                            return Err(failed("page", "StartPage was refused"));
                        }
                        let header = BITMAPINFO {
                            bmiHeader: BITMAPINFOHEADER {
                                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                                biWidth: image.width,
                                biHeight: -image.height,
                                biPlanes: 1,
                                biBitCount: 32,
                                biCompression: BI_RGB,
                                biSizeImage: 0,
                                biXPelsPerMeter: 0,
                                biYPelsPerMeter: 0,
                                biClrUsed: 0,
                                biClrImportant: 0,
                            },
                            bmiColors: [std::mem::zeroed()],
                        };
                        let height = height_dots(
                            image.width,
                            image.height,
                            self.width_dots,
                            self.dpi_x,
                            self.dpi_y,
                        );
                        let lines = StretchDIBits(
                            self.dc,
                            0,
                            0,
                            self.width_dots,
                            height,
                            0,
                            0,
                            image.width,
                            image.height,
                            image.pixels.as_ptr().cast(),
                            &header,
                            DIB_RGB_COLORS,
                            SRCCOPY,
                        );
                        let ended = EndPage(self.dc);
                        if ended <= 0 {
                            EndDoc(self.dc);
                            return Err(failed("page", "EndPage was refused"));
                        }
                        lines
                    };
                    if drawn <= 0 {
                        // SAFETY: closes the document opened above.
                        unsafe { EndDoc(self.dc) };
                        return Err(failed("draw", "StretchDIBits drew nothing"));
                    }
                }
                // SAFETY: closes the document opened above.
                if unsafe { EndDoc(self.dc) } <= 0 {
                    return Err(unavailable());
                }
                outcome_message(PrintOutcome::Printed)
            }
        }

        impl Drop for Printer {
            fn drop(&mut self) {
                // SAFETY: the DC this value created and owns.
                unsafe { DeleteDC(self.dc) };
            }
        }

        fn default_printer_name() -> Option<Vec<u16>> {
            let mut length = 0u32;
            // SAFETY: the first call only asks for the length.
            unsafe { GetDefaultPrinterW(std::ptr::null_mut(), &mut length) };
            if length == 0 {
                return None;
            }
            let mut name = vec![0u16; length as usize];
            // SAFETY: `name` holds `length` characters, as the driver asked.
            (unsafe { GetDefaultPrinterW(name.as_mut_ptr(), &mut length) } != 0).then_some(name)
        }

        /// The driver's own settings for the printer, with the receipt's
        /// paper size; returned as the whole DEVMODEW buffer (it carries
        /// driver data after the public fields).
        fn receipt_mode(name: &[u16], width_mm: f64, height_mm: f64) -> Result<Vec<u8>, String> {
            let mut handle = PRINTER_HANDLE::default();
            // SAFETY: `name` is NUL-terminated; `handle` receives the printer.
            if unsafe { OpenPrinterW(name.as_ptr(), &mut handle, std::ptr::null()) } == 0 {
                return Err(unavailable());
            }
            // SAFETY: a live printer handle; the first call asks for the size,
            // the next ones read and update a buffer of that size.
            let mode = unsafe {
                let size = DocumentPropertiesW(
                    std::ptr::null_mut(),
                    handle,
                    name.as_ptr(),
                    std::ptr::null_mut(),
                    std::ptr::null(),
                    0,
                );
                if size < std::mem::size_of::<DEVMODEW>() as i32 {
                    None
                } else {
                    let mut buffer = vec![0u8; size as usize];
                    let mode = buffer.as_mut_ptr().cast::<DEVMODEW>();
                    let read = DocumentPropertiesW(
                        std::ptr::null_mut(),
                        handle,
                        name.as_ptr(),
                        mode,
                        std::ptr::null(),
                        DM_OUT_BUFFER,
                    );
                    if read < 0 {
                        None
                    } else {
                        let paper = &mut (*mode).Anonymous1.Anonymous1;
                        paper.dmPaperSize = DMPAPER_USER;
                        paper.dmPaperWidth = paper_tenths_mm(width_mm);
                        paper.dmPaperLength = paper_tenths_mm(height_mm);
                        (*mode).dmFields |= DM_PAPERSIZE | DM_PAPERWIDTH | DM_PAPERLENGTH;
                        let merged = DocumentPropertiesW(
                            std::ptr::null_mut(),
                            handle,
                            name.as_ptr(),
                            mode,
                            mode,
                            DM_IN_BUFFER | DM_OUT_BUFFER,
                        );
                        (merged >= 0).then_some(buffer)
                    }
                }
            };
            // SAFETY: the handle opened above.
            unsafe { ClosePrinter(handle) };
            mode.ok_or_else(unavailable)
        }
    }
}

#[cfg(not(windows))]
mod native {
    use tauri::webview::PlatformWebview;

    const UNSUPPORTED: &str = "الطباعة المباشرة متاحة على ويندوز فقط";

    pub fn print_as_image(
        _platform: &PlatformWebview,
        _width_mm: f64,
        _height_mm: f64,
        _reply: tauri::async_runtime::Sender<Result<(), String>>,
    ) -> Result<(), String> {
        Err(UNSUPPORTED.to_string())
    }

    pub fn show_system_dialog(_platform: &PlatformWebview) -> Result<(), String> {
        Err(UNSUPPORTED.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_a_receipt_size_from_millimetres_to_inches() {
        let (width, height) = page_inches(80.0, 254.0).unwrap();
        assert!((width - 80.0 / 25.4).abs() < 1e-9);
        assert!((height - 10.0).abs() < 1e-9);
    }

    #[test]
    fn refuses_sizes_that_are_not_a_receipt() {
        for (width, height) in [
            (0.0, 100.0),
            (80.0, 0.0),
            (300.0, 100.0),
            (80.0, 6000.0),
            (f64::NAN, 100.0),
            (80.0, f64::INFINITY),
        ] {
            assert!(page_inches(width, height).is_err(), "{width}x{height}");
        }
    }

    #[test]
    fn refuses_a_receipt_taller_than_windows_can_describe() {
        // DEVMODE holds tenths of a millimetre in an i16 (3276.7mm). A longer
        // page would be silently clamped by the driver while the PDF keeps
        // its full height.
        assert!(page_inches(80.0, 3276.7).is_ok());
        assert!(page_inches(80.0, 3276.8).is_err());
    }

    #[test]
    fn keeps_the_receipt_aspect_when_x_and_y_resolution_differ() {
        // a 576x1000 picture at 203dpi: square dots, so the same height
        assert_eq!(height_dots(576, 1000, 576, 203, 203), 1000);
        // at 203x406 the printer needs twice the vertical dots for the same paper
        assert_eq!(height_dots(576, 1000, 576, 203, 406), 2000);
    }

    #[test]
    fn gives_the_driver_the_paper_in_tenths_of_a_millimetre() {
        assert_eq!(paper_tenths_mm(72.0), 720);
        assert_eq!(paper_tenths_mm(123.46), 1235);
        // A Windows paper field holds at most 3276.7mm.
        assert_eq!(paper_tenths_mm(5000.0), i16::MAX);
    }

    #[test]
    fn rounds_the_image_up_to_whole_printer_dots() {
        // 72mm at 203 dots per inch is the printer's 576-dot head (575.5 → 576).
        assert_eq!(dots_for_mm(72.0, 203), 576);
        assert_eq!(dots_for_mm(25.4, 300), 300);
    }

    #[test]
    fn explains_a_missing_printer_and_other_failures_in_arabic() {
        assert_eq!(outcome_message(PrintOutcome::Printed), Ok(()));
        assert_eq!(
            outcome_message(PrintOutcome::PrinterUnavailable),
            Err("الطابعة غير متصلة أو غير مضبوطة كطابعة افتراضية".to_string())
        );
        assert_eq!(
            outcome_message(PrintOutcome::Failed),
            Err("تعذرت الطباعة".to_string())
        );
    }
}
