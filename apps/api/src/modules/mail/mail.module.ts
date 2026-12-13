import { Global, Injectable, Logger, Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  private createTransporter() {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === 'true' || port === 465;

    if (!host || !user || !pass) {
      return null;
    }

    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
  }

  async sendPasswordResetEmail(params: {
    toEmail: string;
    fullName: string;
    resetUrl: string;
    expiresMinutes: number;
  }) {
    const transporter = this.createTransporter();
    const from = process.env.MAIL_FROM || '"MediCare Pharmacy" <no-reply@medicare-pharmacy.local>';
    const subject = 'Password Reset Request – MediCare Pharmacy';

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F8FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#059669,#0D9488);padding:24px 32px;color:#FFFFFF;">
              <h1 style="margin:0;font-size:20px;font-weight:700;">MediCare Pharmacy</h1>
              <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Password Reset Request</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">
                Hello <strong>${params.fullName}</strong>,
              </p>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#334155;">
                We received a request to reset the password for your MediCare Pharmacy account. Click the button below to choose a new password:
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                <tr>
                  <td align="center" bgcolor="#059669" style="border-radius:10px;">
                    <a href="${params.resetUrl}" target="_blank" style="display:inline-block;padding:13px 28px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#475569;">
                This password reset link will expire in <strong>${params.expiresMinutes} minutes</strong> and can only be used once.
              </p>
              <p style="margin:0 0 16px;font-size:12px;line-height:1.6;color:#64748B;word-break:break-all;">
                If the button above does not work, copy and paste this link into your browser:<br />
                <a href="${params.resetUrl}" style="color:#059669;">${params.resetUrl}</a>
              </p>
              <hr style="border:none;border-top:1px solid #E2E8F0;margin:24px 0;" />
              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                If you did not request a password reset, please ignore this email. Your password will remain unchanged.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = [
      `Hello ${params.fullName},`,
      '',
      'We received a request to reset your MediCare Pharmacy password.',
      `Reset your password here (expires in ${params.expiresMinutes} minutes):`,
      params.resetUrl,
      '',
      'If you did not request a password reset, please ignore this email.',
    ].join('\n');

    if (!transporter) {
      this.logger.warn(
        `SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_PASS missing in .env). Password reset email to ${params.toEmail} was not transmitted via SMTP.`,
      );
      return { delivered: false };
    }

    const info = await transporter.sendMail({
      from,
      to: params.toEmail,
      subject,
      text,
      html,
    });

    this.logger.log(`Password reset email sent to ${params.toEmail} (messageId=${info.messageId})`);
    return { delivered: true, messageId: info.messageId };
  }
}

@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
