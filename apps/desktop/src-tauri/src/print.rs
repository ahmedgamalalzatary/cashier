//! Printing without the browser's print window. An 80mm receipt goes straight
//! to the PC's default printer; an A4 document opens only the Windows printer
//! picker, because the default printer is the receipt printer.

/// Receipt paper: anything outside this is a measuring mistake, not a receipt.
const MIN_WIDTH_MM: f64 = 40.0;
const MAX_WIDTH_MM: f64 = 120.0;
const MIN_HEIGHT_MM: f64 = 20.0;
const MAX_HEIGHT_MM: f64 = 5000.0;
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
    let (width, height) = page_inches(width_mm, height_mm)?;
    let (sender, mut receiver) = tauri::async_runtime::channel::<Result<(), String>>(1);
    webview
        .with_webview(move |platform| {
            if let Err(error) = native::print_silently(&platform, width, height, sender.clone()) {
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
    use super::{PrintOutcome, outcome_message};
    use tauri::webview::PlatformWebview;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
        COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE, COREWEBVIEW2_PRINT_STATUS_SUCCEEDED,
        ICoreWebView2, ICoreWebView2_2, ICoreWebView2_16, ICoreWebView2Environment6,
    };
    use webview2_com::PrintCompletedHandler;
    use windows_core::Interface;

    type Reply = tauri::async_runtime::Sender<Result<(), String>>;

    fn core_webview(platform: &PlatformWebview) -> Result<ICoreWebView2, String> {
        // SAFETY: called on the webview's own thread inside `with_webview`.
        unsafe { platform.controller().CoreWebView2() }.map_err(|error| error.to_string())
    }

    pub fn print_silently(
        platform: &PlatformWebview,
        width_inches: f64,
        height_inches: f64,
        reply: Reply,
    ) -> Result<(), String> {
        let webview = core_webview(platform)?;
        let printing: ICoreWebView2_16 = webview
            .cast()
            .map_err(|_| "نسخة WebView2 على هذا الجهاز قديمة ولا تدعم الطباعة المباشرة".to_string())?;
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
            let handler = PrintCompletedHandler::create(Box::new(move |result, status| {
                let outcome = if result.is_err() {
                    PrintOutcome::Failed
                } else if status == COREWEBVIEW2_PRINT_STATUS_SUCCEEDED {
                    PrintOutcome::Printed
                } else if status == COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE {
                    PrintOutcome::PrinterUnavailable
                } else {
                    PrintOutcome::Failed
                };
                let _ = reply.try_send(outcome_message(outcome));
                Ok(())
            }));
            printing
                .Print(&settings, &handler)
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
}

#[cfg(not(windows))]
mod native {
    use tauri::webview::PlatformWebview;

    const UNSUPPORTED: &str = "الطباعة المباشرة متاحة على ويندوز فقط";

    pub fn print_silently(
        _platform: &PlatformWebview,
        _width_inches: f64,
        _height_inches: f64,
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
