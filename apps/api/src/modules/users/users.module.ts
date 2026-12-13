import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import {
  createUserSchema,
  CreateUserInput,
  PERMISSIONS,
  updateUserSchema,
  UpdateUserInput,
} from '@pharmacy/shared';
import { PrismaService } from '../../prisma/prisma.module';
import { AuditService } from '../audit/audit.module';
import {
  AuthenticatedUser,
  CurrentUser,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/auth-helpers';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async listUsers(page = 1, limit = 20, search?: string) {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * safeLimit;
    const where = search?.trim()
      ? {
          OR: [
            { fullName: { contains: search.trim(), mode: 'insensitive' as const } },
            { username: { contains: search.trim(), mode: 'insensitive' as const } },
            { email: { contains: search.trim(), mode: 'insensitive' as const } },
          ],
        }
      : {};

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: safeLimit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          phone: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          role: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items,
      meta: { total, page, limit: safeLimit, totalPages: Math.max(1, Math.ceil(total / safeLimit)) },
    };
  }

  async listRoles() {
    return this.prisma.role.findMany({
      orderBy: { code: 'asc' },
      include: {
        _count: { select: { users: true, permissions: true } },
      },
    });
  }

  async createUser(input: CreateUserInput, actorId: string) {
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { username: input.username.toLowerCase() },
          { email: input.email.toLowerCase() },
        ],
      },
    });
    if (existing) {
      throw new ConflictException('Username or email already exists');
    }

    const role = await this.prisma.role.findUnique({ where: { code: input.roleCode } });
    if (!role) throw new BadRequestException('Invalid role code');

    const passwordHash = await bcrypt.hash(input.password, 10);
    const created = await this.prisma.user.create({
      data: {
        username: input.username.toLowerCase(),
        fullName: input.fullName.trim(),
        email: input.email.toLowerCase(),
        phone: input.phone || null,
        passwordHash,
        roleId: role.id,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phone: true,
        isActive: true,
        role: { select: { code: true, name: true } },
      },
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'USER_CREATED',
      entity: 'User',
      entityId: created.id,
      afterValue: { username: created.username, role: role.code },
    });

    return created;
  }

  async updateUser(id: string, input: UpdateUserInput, actorId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!existing) throw new NotFoundException('User not found');

    let roleId = existing.roleId;
    if (input.roleCode) {
      const role = await this.prisma.role.findUnique({ where: { code: input.roleCode } });
      if (!role) throw new BadRequestException('Invalid role code');
      roleId = role.id;
    }

    const data: Record<string, unknown> = {
      ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
      ...(input.email !== undefined ? { email: input.email.toLowerCase() } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      roleId,
    };

    if (input.newPassword) {
      data.passwordHash = await bcrypt.hash(input.newPassword, 10);
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phone: true,
        isActive: true,
        role: { select: { code: true, name: true } },
      },
    });

    await this.audit.log({
      actorUserId: actorId,
      action: 'USER_UPDATED',
      entity: 'User',
      entityId: id,
      beforeValue: { isActive: existing.isActive, role: existing.role.code },
      afterValue: { isActive: updated.isActive, role: updated.role.code },
    });

    return updated;
  }
}

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get('users')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  listUsers(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.usersService.listUsers(Number(page) || 1, Number(limit) || 20, search);
  }

  @Post('users')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  createUser(
    @Body(new ZodValidationPipe(createUserSchema)) body: CreateUserInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.usersService.createUser(body, actor.id);
  }

  @Patch('users/:id')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  updateUser(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUserInput,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.usersService.updateUser(id, body, actor.id);
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.USERS_MANAGE)
  listRoles() {
    return this.usersService.listRoles();
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
