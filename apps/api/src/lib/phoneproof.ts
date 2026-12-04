// Phone-ownership proof: issued only after a correct OTP, bound to ONE phone and ONE purpose, short-lived, single-use.
import { OtpCode } from '../models.js';
import { mac, safeEq } from './auth.js';

export const PROOF_PURPOSES = ['login', 'order', 'profile'] as const;
export type ProofPurpose = (typeof PROOF_PURPOSES)[number];
export const PROOF_TTL_SEC = 600;

/** token = phone.exp.purpose.otpId.sig */
export async function issueProof(secret: string, phone: string, purpose: ProofPurpose, otpId: number): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + PROOF_TTL_SEC;
  return `${phone}.${exp}.${purpose}.${otpId}.${await mac(secret, 'ptok2', `${phone}|${exp}|${purpose}|${otpId}`)}`;
}

/** Returns the proven phone, or null. Consumes the proof (atomic), so a second use fails. */
export async function consumeProof(secret: string, token: unknown, purpose: ProofPurpose, expectPhone?: string): Promise<string | null> {
  const [phone, exp, p, id, sig] = String(token || '').split('.');
  if (!/^01\d{9}$/.test(phone || '') || !exp || p !== purpose || !/^\d+$/.test(id || '') || !sig) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  if (expectPhone && expectPhone !== phone) return null;
  if (!safeEq(sig, await mac(secret, 'ptok2', `${phone}|${exp}|${p}|${id}`))) return null;
  const r: any = await OtpCode.updateOne({ id: Number(id), phone, consumed: { $ne: 1 } }, { $set: { consumed: 1 } });
  return (r.modifiedCount ?? r.nModified ?? 0) === 1 ? phone : null;
}
