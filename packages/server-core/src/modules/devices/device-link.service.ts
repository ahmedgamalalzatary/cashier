import { createHash, randomBytes } from "node:crypto";
import { HttpError } from "../../middleware/error.js";
import { hashCode } from "../link-codes/link-codes.service.js";
import type { DeviceLinkRepository } from "./device-link.repository.js";

// Same alphabet and length the link-code screen hands out (plan 7.4).
const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
// One message for every refusal, so a guess learns nothing about real codes.
const INVALID_CODE = "كود الربط غير صحيح أو منتهي الصلاحية";

/**
 * A good code for a branch other than the one the PC holds. Told apart from a
 * wrong code (whoever typed it already holds it), so the PC can offer to move
 * to that branch. The code is not spent.
 */
export class OtherBranchCodeError extends HttpError {
  readonly code = "OTHER_BRANCH";
  readonly data: { branchName: string };
  constructor(branchName: string) {
    super(409, `كود الربط هذا لفرع «${branchName}»`);
    this.data = { branchName };
  }
}

export function hashDeviceToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Links a shop PC to the branch its one-time code was made for (plan Phase 9).
 * The PC receives its device token once; online keeps only the token's hash.
 */
export class DeviceLinkService {
  constructor(
    private repo: DeviceLinkRepository,
    private now: () => Date = () => new Date(),
  ) {}

  async link(rawCode: string, appVersion?: string, expectedBranchId?: string) {
    // People type codes from a screen: forgive case, spaces and a dash.
    const code = rawCode.replace(/[\s-]/g, "").toUpperCase();
    if (!CODE_PATTERN.test(code)) throw new HttpError(400, INVALID_CODE);

    const codeHash = hashCode(code);
    const at = this.now();
    const deviceToken = randomBytes(32).toString("base64url");
    // Diagnostic only: a missing or odd version must never stop a real link.
    const version = appVersion?.trim().slice(0, 64) || undefined;
    const branch = await this.repo.transaction(async (repo) => {
      const found = await repo.findCodeForUpdate(codeHash);
      if (
        !found ||
        found.usedAt ||
        found.expiresAt.getTime() <= at.getTime() ||
        !found.branchIsActive
      )
        throw new HttpError(400, INVALID_CODE);
      // A PC that already holds another branch cannot take this code as it
      // is; it may move there only after clearing its data, so it is told
      // whose code this is. Refused inside the lock, before anything is spent.
      if (expectedBranchId !== undefined && found.branchId !== expectedBranchId)
        throw new OtherBranchCodeError(found.branchName);
      await repo.markCodeUsed(codeHash, at);
      await repo.replaceDevice(
        found.branchId,
        hashDeviceToken(deviceToken),
        at,
        version,
      );
      return { id: found.branchId, name: found.branchName };
    });
    return { deviceToken, branch };
  }
}
