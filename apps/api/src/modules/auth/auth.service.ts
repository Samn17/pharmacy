import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { ChangePasswordInput, LoginInput, ResetPasswordInput } from '@pharmacy/shared';
import { PrismaService } from '../../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import { MailService } from '../mail/mail.module';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private audit: AuditService,
    private mail: MailService,
  ) {}

  private hashRefreshToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  private async issueTokens(userId: string, roleCode: string) {
    const accessToken = this.jwtService.sign({ sub: userId, role: roleCode }, { expiresIn: '15m' });
    const rawRefresh = crypto.randomBytes(48).toString('hex');
    const tokenHash = this.hashRefreshToken(rawRefresh);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: { userId, tokenHash, expiresAt },
    });

    return { accessToken, refreshToken: rawRefresh };
  }

  async login(input: LoginInput, ipAddress?: string) {
    const id = input.identifier.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ username: id }, { email: id }],
      },
      include: {
        role: {
          include: { permissions: { include: { permission: true } } },
        },
        permissionOverrides: { include: { permission: true } },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials or inactive account');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials or inactive account');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.issueTokens(user.id, user.role.code);

    await this.audit.log({
      actorUserId: user.id,
      action: 'AUTH_LOGIN',
      entity: 'User',
      entityId: user.id,
      ipAddress,
    });

    const permSet = new Set(user.role.permissions.map((rp) => rp.permission.code));
    for (const ov of user.permissionOverrides) {
      if (ov.granted) permSet.add(ov.permission.code);
      else permSet.delete(ov.permission.code);
    }

    return {
      ...tokens,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        roleCode: user.role.code,
        roleName: user.role.name,
        permissions: Array.from(permSet),
      },
    };
  }

  async refresh(rawRefreshToken: string) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }
    const tokenHash = this.hashRefreshToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { role: true } } },
    });

    if (
      !existing ||
      existing.revokedAt ||
      existing.expiresAt < new Date() ||
      !existing.user.isActive
    ) {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }

    const nextTokens = await this.issueTokens(existing.userId, existing.user.role.code);
    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedBy: this.hashRefreshToken(nextTokens.refreshToken),
      },
    });

    return nextTokens;
  }

  async logout(userId: string, rawRefreshToken?: string) {
    if (rawRefreshToken) {
      const tokenHash = this.hashRefreshToken(rawRefreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { userId, tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await this.audit.log({
      actorUserId: userId,
      action: 'AUTH_LOGOUT',
      entity: 'User',
      entityId: userId,
    });
    return { message: 'Logged out successfully' };
  }

  async changePassword(userId: string, input: ChangePasswordInput) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    const matches = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!matches) {
      throw new BadRequestException('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(input.newPassword, 10);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      actorUserId: userId,
      action: 'AUTH_PASSWORD_CHANGED',
      entity: 'User',
      entityId: userId,
    });

    return { message: 'Password updated successfully. Please sign in again.' };
  }

  async requestPasswordReset(identifier?: string) {
    if (!identifier?.trim()) {
      throw new BadRequestException('Username or email is required');
    }
    const id = identifier.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: {
        isActive: true,
        OR: [{ username: id }, { email: id }],
      },
      select: { id: true, email: true, fullName: true },
    });

    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = this.hashRefreshToken(rawToken);
      const expiresMinutes = 30;
      const expiresAt = new Date(Date.now() + expiresMinutes * 60 * 1000);

      await this.prisma.$transaction([
        this.prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        }),
        this.prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt,
          },
        }),
      ]);

      const appUrl = (process.env.APP_URL || process.env.CORS_ORIGIN || 'http://localhost:3000').replace(
        /\/$/,
        '',
      );
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;

      try {
        await this.mail.sendPasswordResetEmail({
          toEmail: user.email,
          fullName: user.fullName,
          resetUrl,
          expiresMinutes,
        });
      } catch (err) {
        // Log failure server-side without leaking account existence
        console.error('Failed to transmit password reset email:', err);
      }

      await this.audit.log({
        actorUserId: user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entity: 'User',
        entityId: user.id,
      });
    }

    return {
      message:
        'If an active account matches that username or email, a password reset link has been sent to the registered email address.',
    };
  }

  async resetPassword(input: ResetPasswordInput) {
    const tokenHash = this.hashRefreshToken(input.token.trim());
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, isActive: true } } },
    });

    if (!record || record.usedAt || record.expiresAt <= new Date() || !record.user.isActive) {
      throw new BadRequestException('This password reset link is invalid or has expired');
    }

    const passwordHash = await bcrypt.hash(input.newPassword, 10);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      actorUserId: record.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entity: 'User',
      entityId: record.userId,
    });

    return {
      message: 'Your password has been reset successfully. You can now sign in with your new password.',
    };
  }
}
