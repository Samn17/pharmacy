import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.module';
import { AuthenticatedUser } from '../../common/auth-helpers';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET || 'sehatplus-local-dev-jwt-secret-key-2026',
    });
  }

  async validate(payload: { sub: string }): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        role: {
          include: {
            permissions: { include: { permission: true } },
          },
        },
        permissionOverrides: {
          include: { permission: true },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or not found');
    }

    const permSet = new Set(user.role.permissions.map((rp) => rp.permission.code));
    for (const override of user.permissionOverrides) {
      if (override.granted) {
        permSet.add(override.permission.code);
      } else {
        permSet.delete(override.permission.code);
      }
    }

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      roleCode: user.role.code,
      roleName: user.role.name,
      permissions: Array.from(permSet),
    };
  }
}
