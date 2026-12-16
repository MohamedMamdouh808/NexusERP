import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Req,
  Res,
  Ip,
  HttpCode,
  HttpStatus,
  Inject,
} from '@nestjs/common';
import type { Response } from 'express';
import { Authenticated, Public } from '../../common/decorators/require-permission.decorator';
import { ApiOperation } from '@nestjs/swagger';
import { ERROR_CODES } from '@nexuserp/shared';
import { AppException } from '../../common/errors/all-exceptions.filter';
import { AuthService } from './auth.service';
import type { SessionRequest } from './guards/session.guard';
import { ApiOkResponse } from '@nestjs/swagger';
import { MeResponseDto } from './dto/me-response.dto';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { registerSchema, type RegisterDto } from './dto/register.dto';
import { loginSchema, type LoginDto } from './dto/login.dto';
import { changePasswordSchema, type ChangePasswordDto } from './dto/change-password.dto';
import { passwordResetRequestSchema, passwordResetConfirmSchema } from './dto/password-reset.dto';
import { updateOwnNameSchema } from './dto/update-own-name.dto';
import {
  switchOrganizationSchema,
  type SwitchOrganizationDto,
} from './dto/switch-organization.dto';
import { CONFIGURATION } from '../../config/configuration.module';
import type { Configuration } from '../../config/configuration';

/**
 * Authentication controller. Register, login, and health are the only public
 * routes (FR-015). All other endpoints require a valid session and declare
 * a permission (default-deny, Constitution Principle II).
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(CONFIGURATION) private readonly configuration: Configuration,
  ) {}

  /**
   * Register a new user with their first organization. Public route.
   * Creates user, organization, membership, roles, permissions, warehouse,
   * and document sequences in one atomic transaction.
   */
  @Public()
  @Post('register')
  async register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterDto) {
    return this.authService.register(
      body.email,
      body.password,
      body.organizationName,
      body.currencyCode,
    );
  }

  /**
   * Log in with email and password. Public route. Issues an opaque session
   * cookie (HttpOnly, Secure, SameSite=Lax) and a CSRF token.
   */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginDto,
    @Res({ passthrough: true }) response: Response,
    @Ip() clientAddress: string,
  ) {
    const result = await this.authService.login(body.email, body.password, clientAddress);

    // Issue opaque session cookie
    response.cookie('session_id', result.sessionToken, {
      httpOnly: true,
      secure: this.configuration.isProduction,
      sameSite: 'lax',
      path: '/',
    });

    // Issue CSRF token cookie (readable by JS for X-CSRF-Token header)
    response.cookie('csrf_token', result.csrfToken, {
      httpOnly: false,
      secure: this.configuration.isProduction,
      sameSite: 'lax',
      path: '/',
    });

    return {
      user: result.user,
      membership: result.membership,
    };
  }

  /** Request a password reset. Public; always 202; no account-existence oracle. */
  @Public()
  @Post('password-reset/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestPasswordReset(
    @Body(new ZodValidationPipe(passwordResetRequestSchema)) body: { email: string },
    @Ip() clientAddress: string,
  ) {
    return this.authService.requestPasswordReset(body.email, clientAddress);
  }

  /** Confirm a hashed single-use reset token and set a new password. Public; token is the credential. */
  @Public()
  @Post('password-reset/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmPasswordReset(
    @Body(new ZodValidationPipe(passwordResetConfirmSchema))
    body: {
      token: string;
      newPassword: string;
    },
  ) {
    return this.authService.resetPassword(body.token, body.newPassword);
  }

  /**
   * Log out. Invalidates the session and clears cookies. Requires a valid session.
   *
   * `@Authenticated()` means "a session, but no specific permission": the session
   * guard still authenticates the caller. Without it the default-deny guard answers
   * 403 for everybody, and the session is never invalidated server-side.
   */
  @Authenticated()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() request: SessionRequest, @Res({ passthrough: true }) response: Response) {
    const sessionId = (request.cookies as Record<string, string | undefined> | undefined)?.[
      'session_id'
    ];
    if (sessionId) {
      await this.authService.logout(sessionId);
    }

    response.clearCookie('session_id', { path: '/' });
    response.clearCookie('csrf_token', { path: '/' });

    return { message: 'Logged out.' };
  }

  /**
   * Returns the current user's identity and active organization membership.
   * Requires a valid session.
   */
  @Authenticated()
  @Get('me')
  @ApiOkResponse({
    description: 'The current user, membership and organization',
    type: MeResponseDto,
  })
  async me(@Req() request: SessionRequest) {
    if (!request.userId || !request.membershipId) {
      throw new AppException(ERROR_CODES.UNAUTHENTICATED, [], 'Not authenticated.');
    }

    return this.authService.me(request.userId, request.membershipId, request.identity);
  }

  @Authenticated()
  @Patch('me')
  @ApiOperation({ summary: 'Update the signed-in member\u2019s own display name' })
  async updateMe(
    @Req() request: SessionRequest,
    @Body(new ZodValidationPipe(updateOwnNameSchema)) body: { name: string; version: number },
  ) {
    if (!request.userId || !request.membershipId) {
      throw new AppException(ERROR_CODES.UNAUTHENTICATED, [], 'Not authenticated.');
    }
    return this.authService.updateOwnName(
      request.userId,
      request.membershipId,
      body.name,
      body.version,
    );
  }

  /**
   * Change the authenticated user's own password. Rotates the current session,
   * invalidates all other sessions in every organization, and clears the
   * forced-change flag. CSRF-protected.
   *
   * `@Authenticated()` here means "a session, but no specific PERMISSION": the
   * global SessionGuard still demands a valid session, and the global
   * PasswordChangeGuard still lets this one endpoint through while the forced
   * change is pending. Without it the default-deny guard rejects every caller
   * with 403 - including the users the endpoint exists for.
   */
  @Authenticated()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Req() request: SessionRequest,
    @Res({ passthrough: true }) response: Response,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePasswordDto,
  ) {
    if (!request.userId || !request.membershipId) {
      throw new AppException(ERROR_CODES.UNAUTHENTICATED, [], 'Not authenticated.');
    }

    const { rawToken } = await this.authService.changeOwnPassword({
      userId: request.userId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      sessionId:
        (request.cookies as Record<string, string | undefined> | undefined)?.['session_id'] ?? '',
    });

    // Issue fresh session cookie
    response.cookie('session_id', rawToken, {
      httpOnly: true,
      secure: this.configuration.isProduction,
      sameSite: 'lax',
      path: '/',
    });

    // Issue fresh CSRF token cookie
    response.cookie('csrf_token', rawToken, {
      httpOnly: false,
      secure: this.configuration.isProduction,
      sameSite: 'lax',
      path: '/',
    });

    return { message: 'Password changed.' };
  }

  /**
   * Returns all organizations the user is a member of, for the organization
   * switcher in the top bar. Requires a valid session.
   */
  @Authenticated()
  @Get('organizations')
  async organizations(@Req() request: SessionRequest) {
    if (!request.userId) {
      throw new AppException(ERROR_CODES.UNAUTHENTICATED, [], 'Not authenticated.');
    }

    return this.authService.getOrganizations(request.userId);
  }

  /**
   * Switches the active organization for the session. Requires membership in
   * the target organization. State-changing: CSRF token validated.
   *
   * `@Authenticated()` means "a session, but no specific permission": the session
   * guard still authenticates the caller, and the service still refuses a target
   * organization the caller is not a member of. Without it the default-deny
   * guard answers 403 for everybody and the switcher in the top bar can never
   * switch.
   */
  @Authenticated()
  @Post('switch-organization')
  async switchOrganization(
    @Body(new ZodValidationPipe(switchOrganizationSchema)) body: SwitchOrganizationDto,
    @Req() request: SessionRequest,
  ) {
    if (!request.userId || !request.membershipId) {
      throw new AppException(ERROR_CODES.UNAUTHENTICATED, [], 'Not authenticated.');
    }

    return this.authService.switchOrganization(
      request.userId,
      request.membershipId,
      body.organizationId,
    );
  }
}
