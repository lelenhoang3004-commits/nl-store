import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { appConfig } from "../config/app.config.js";
import { AUTH_ROLES } from "../config/auth.config.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import { UserService } from "./user.service.js";
import { NotificationService } from "./notification.service.js";
import { BaseService } from "./base.service.js";
import { AppError } from "../utils/app-error.util.js";
import { comparePassword, hashPassword } from "../utils/password.util.js";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/jwt.util.js";
import { parseDurationToMs } from "../utils/duration.util.js";
import { logger } from "../utils/logger.util.js";
import { sendMail } from "../utils/smtp-mailer.util.js";
import { CustomerAddressService } from "./customer-address.service.js";

export class AuthService extends BaseService {
  constructor(repository = new AuthRepository(), userService = new UserService(), notificationService = new NotificationService(), mailSender = sendMail, addressService = new CustomerAddressService()) {
    super(repository);
    this.userService = userService;
    this.notificationService = notificationService;
    this.mailSender = mailSender;
    this.addressService = addressService;
  }

  async register(payload) {
    const normalizedEmail = String(payload.email).trim().toLowerCase();
    if (await this.repository.findByEmail(normalizedEmail)) {
      throw new AppError("Email này đã được sử dụng.", 409, "USER_EMAIL_EXISTS", [{ field: "email", message: "Email này đã được sử dụng.", location: "body", code: "USER_EMAIL_EXISTS" }]);
    }
    const user = await this.userService.createUser({
      email: normalizedEmail, fullName: String(payload.fullName).trim(), phone: normalizePhone(payload.phone),
      address: {
        line1: String(payload.shippingAddress?.detailAddress || payload.address || "").trim(),
        provinceCode: payload.shippingAddress?.provinceCode || null,
        provinceName: payload.shippingAddress?.provinceName || null,
        wardCode: payload.shippingAddress?.wardCode || null,
        wardName: payload.shippingAddress?.wardName || null,
        country: "Vietnam"
      }, password: payload.password,
      role: AUTH_ROLES.CUSTOMER, permissions: [], status: "active"
    });
    if (this.addressService?.ensureDefaultFromRegistration) {
      try {
        await this.addressService.ensureDefaultFromRegistration(user, payload.shippingAddress);
      } catch (error) {
        logger.warn("Customer registered but their default address could not be saved.", {
          userId: user.id,
          code: error?.code || "ADDRESS_SAVE_FAILED"
        });
      }
    }
    await this.notificationService.notifyAdmin({
      type: "user",
      title: "Khách hàng mới đăng ký",
      message: `${user.fullName || user.email || "Khách hàng"} vừa tạo tài khoản.`, 
      link: "#users",
      dedupeKey: `customer-registered:${user.id}`
    });
    return { user };
  }

  async login({ email, identifier, password, remember = false }) {
    const user = await this.repository.findByLogin(email ?? identifier);
    if (!user || !user.isActive() || !user.passwordHash) {
      throw new AppError("Email/số điện thoại hoặc mật khẩu không đúng.", 401, "INVALID_CREDENTIALS");
    }
    const passwordMatched = await bcrypt.compare(password, user.password_hash);
    logger.info("Login password check.", {
      db_user_id: user.id,
      hasPassword: user.hasPassword,
      passwordMatched
    });
    if (!passwordMatched) {
      throw new AppError("Email/số điện thoại hoặc mật khẩu không đúng.", 401, "INVALID_CREDENTIALS");
    }
    return this.issueTokenPair(user, remember);
  }

  getOAuthAuthorization(provider, state) {
    const config = oauthConfig(provider);
    if (!config.clientId || !config.clientSecret) {
      throw new AppError(`Chức năng đăng nhập ${config.label} chưa được cấu hình.`, 503, "OAUTH_NOT_CONFIGURED");
    }
    const params = new URLSearchParams(config.authorizationParams(state));
    return `${config.authorizationUrl}?${params}`;
  }

  async handleOAuthCallback(provider, code) {
    if (!code) throw new AppError("OAuth không trả về mã xác thực.", 400, "OAUTH_CODE_MISSING");
    const config = oauthConfig(provider);
    if (!config.clientId || !config.clientSecret) {
      throw new AppError(`Chức năng đăng nhập ${config.label} chưa được cấu hình.`, 503, "OAUTH_NOT_CONFIGURED");
    }
    const tokenResponse = await fetch(typeof config.tokenUrl === "function" ? config.tokenUrl(code) : config.tokenUrl, config.tokenRequest(code));
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      throw new AppError(`Đăng nhập ${config.label} thất bại.`, 401, "OAUTH_TOKEN_EXCHANGE_FAILED", tokenData?.error);
    }
    const profileResponse = await fetch(config.profileUrl(tokenData.access_token));
    const profile = await profileResponse.json();
    if (!profileResponse.ok || !profile.id) {
      throw new AppError(`Không thể lấy thông tin tài khoản ${config.label}.`, 401, "OAUTH_PROFILE_FAILED");
    }
    const identity = config.mapProfile(profile);
    let user = await this.repository.findByProvider(provider, identity.providerId, identity.email);
    if (user) {
      user = await this.repository.linkOAuthProvider(user.id, { provider, providerId: identity.providerId, email: identity.email, avatarUrl: identity.avatarUrl });
    } else {
      user = await this.repository.createOAuthUser({ ...identity, provider });
    }
    if (!user.isActive()) throw new AppError("Tài khoản đã bị khóa.", 403, "ACCOUNT_INACTIVE");
    return this.issueTokenPair(user, true);
  }

  async sendPhoneOtp(rawPhone) {
    const phone = normalizePhone(rawPhone);
    const latest = await this.repository.getLatestOtp(phone);
    if (latest) {
      const elapsed = Number(latest.seconds_since_created || 0);
      if (elapsed < appConfig.otpResendCooldownSeconds) {
        throw new AppError(`Vui lòng chờ ${appConfig.otpResendCooldownSeconds - elapsed} giây trước khi gửi lại.`, 429, "OTP_RESEND_COOLDOWN");
      }
    }
    const otp = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    const otpHash = await hashPassword(otp);
    const expiresAt = new Date(Date.now() + appConfig.otpExpiresInSeconds * 1000);
    await this.repository.saveOtp(phone, otpHash, expiresAt);
    const user = await this.repository.findByPhone(phone);
    return { phone, expiresIn: appConfig.otpExpiresInSeconds, resendAfter: appConfig.otpResendCooldownSeconds, requiresPassword: !user?.passwordHash };
  }

  async verifyPhoneOtp({ phone: rawPhone, otp, password }) {
    const phone = normalizePhone(rawPhone);
    const record = await this.repository.getLatestOtp(phone);
    if (!record || record.consumed_at || new Date(record.expires_at).getTime() <= Date.now()) {
      throw new AppError("Mã OTP không tồn tại hoặc đã hết hạn.", 422, "OTP_EXPIRED");
    }
    if (Number(record.attempts || 0) >= 5) {
      throw new AppError("Bạn đã nhập sai OTP quá nhiều lần. Vui lòng gửi mã mới.", 429, "OTP_TOO_MANY_ATTEMPTS");
    }
    if (!await comparePassword(String(otp), record.otp_hash)) {
      await this.repository.incrementOtpAttempts(record.id);
      throw new AppError("Mã OTP không đúng.", 422, "OTP_INVALID");
    }
    await this.repository.consumeOtp(record.id);
    const passwordHash = password ? await hashPassword(password) : null;
    let user = await this.repository.findByPhone(phone);
    user = user
      ? await this.repository.verifyPhoneAndSetPassword(user.id, passwordHash)
      : await this.repository.createPhoneUser(phone, passwordHash);
    return this.issueTokenPair(user, true);
  }


  async forgotPassword({ email }) {
    const normalizedEmail = normalizeEmail(email);
    const genericResult = {
      message: PASSWORD_RESET_GENERIC_MESSAGE,
      resendAfter: appConfig.passwordResetResendCooldownSeconds,
      expiresIn: appConfig.passwordResetExpiresInSeconds
    };

    const user = await this.repository.findByEmail(normalizedEmail);
    if (!user || !user.isActive()) {
      return genericResult;
    }

    const latest = await this.repository.getLatestPasswordResetToken(user.id);
    if (latest && !latest.used_at) {
      const elapsed = Number(latest.seconds_since_created || 0);
      if (elapsed < appConfig.passwordResetResendCooldownSeconds) {
        return genericResult;
      }
    }

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    const expiresAt = new Date(Date.now() + appConfig.passwordResetExpiresInSeconds * 1000);
    const normalizedUserEmail = normalizeEmail(user.email || normalizedEmail);
    const codeHash = await hashPassword(code);
    const resetTokenId = await this.repository.savePasswordResetToken(user.id, codeHash, expiresAt);
    try {
      await sendPasswordResetEmail(normalizedUserEmail, code, this.mailSender);
    } catch (error) {
      try {
        await this.repository.consumePasswordResetToken(resetTokenId);
      } catch (consumeError) {
        logger.error("Unable to invalidate an undelivered password reset token.", {
          code: consumeError?.code || consumeError?.name || "TOKEN_INVALIDATION_FAILED"
        });
      }
      logger.warn("Password reset email could not be sent.", {
        code: error?.code || error?.name || "EMAIL_SEND_FAILED"
      });
      return genericResult;
    }
    return genericResult;
  }

  async resetPassword({ email, code, password, confirmPassword }) {
    if (password !== confirmPassword) {
      throw new AppError("Xác nhận mật khẩu không khớp.", 422, "PASSWORD_CONFIRMATION_MISMATCH");
    }

    const user = await this.repository.findByEmail(normalizeEmail(email));
    if (!user || !user.isActive()) {
      throw new AppError("Mã xác thực không đúng hoặc đã hết hạn.", 422, "PASSWORD_RESET_INVALID");
    }

    const record = await this.repository.getLatestPasswordResetToken(user.id);
    if (!record || record.used_at || new Date(record.expires_at).getTime() <= Date.now()) {
      throw new AppError("Mã xác thực không đúng hoặc đã hết hạn.", 422, "PASSWORD_RESET_INVALID");
    }
    if (Number(record.attempts || 0) >= appConfig.passwordResetMaxAttempts) {
      throw new AppError("Bạn đã nhập sai mã quá nhiều lần. Vui lòng gửi mã mới.", 429, "PASSWORD_RESET_TOO_MANY_ATTEMPTS");
    }
    if (!/^\d{6}$/.test(String(code || "")) || !await comparePassword(String(code), record.code_hash)) {
      await this.repository.incrementPasswordResetAttempts(record.id);
      throw new AppError("Mã xác thực không đúng hoặc đã hết hạn.", 422, "PASSWORD_RESET_INVALID");
    }

    await this.repository.consumePasswordResetToken(record.id);
    await this.repository.updatePasswordHash(user.id, await hashPassword(password));
    return { message: "Mật khẩu đã được đặt lại thành công." };
  }

  async refresh(refreshToken, audience = "customer") {
    if (!refreshToken) throw new AppError("Refresh token is required.", 401, "REFRESH_TOKEN_REQUIRED");
    let payload;
    try { payload = verifyRefreshToken(refreshToken); }
    catch { throw new AppError("Refresh token is invalid or expired.", 401, "INVALID_REFRESH_TOKEN"); }
    const user = await this.repository.findById(payload.sub);
    if (!user || !user.isActive() || !user.refreshTokenHash || !await comparePassword(refreshToken, user.refreshTokenHash)) {
      throw new AppError("Refresh token is invalid.", 401, "INVALID_REFRESH_TOKEN");
    }
    const isAdminRole = [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF].includes(String(user.role || "").toUpperCase());
    if ((audience === "admin") !== isAdminRole) {
      throw new AppError("Refresh token does not match this application session.", 403, "REFRESH_AUDIENCE_MISMATCH");
    }
    return this.issueTokenPair(user, Boolean(payload.remember));
  }

  async logout(refreshToken = null, audience = "customer") {
    if (!refreshToken) return;
    try {
      const payload = verifyRefreshToken(refreshToken);
      const user = await this.repository.findById(payload.sub);
      const isAdminRole = [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF].includes(String(user?.role || "").toUpperCase());
      if (!user || (audience === "admin") !== isAdminRole) return;
      await this.repository.revokeRefreshToken(payload.sub);
    }
    catch (error) { logger.warn("Logout received an invalid refresh token.", { code: error.code || error.name }); }
  }

  async getCurrentUser(userId) {
    const user = await this.repository.findById(userId);
    if (!user || !user.isActive()) {
      throw new AppError("Phiên đăng nhập không hợp lệ.", 401, "CURRENT_USER_NOT_FOUND");
    }
    return user.toSafeJSON();
  }

  async issueTokenPair(user, remember = false) {
    const accessToken = signAccessToken({ sub: String(user.id), role: user.role, permissions: user.permissions });
    const refreshToken = signRefreshToken({ sub: String(user.id), remember }, remember);
    await this.repository.saveRefreshToken(user.id, await hashPassword(refreshToken), this.createRefreshExpiresAt(remember));
    return { user: user.toSafeJSON(), accessToken, refreshToken, tokenType: "Bearer", expiresIn: appConfig.jwtAccessExpiresIn, remember };
  }

  createRefreshExpiresAt(remember = false) {
    return new Date(Date.now() + parseDurationToMs(
      remember ? appConfig.jwtRememberRefreshExpiresIn : appConfig.jwtRefreshExpiresIn,
      remember ? 2592000000 : 604800000
    ));
  }
}


const PASSWORD_RESET_GENERIC_MESSAGE = "Nếu email hợp lệ, mã xác thực đã được gửi.";

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

async function sendPasswordResetEmail(email, code, mailSender = sendMail) {
  const subject = "Mã đặt lại mật khẩu N&L Store";
  const text = `Mã xác thực đặt lại mật khẩu của bạn là ${code}. Mã có hiệu lực trong 10 phút, chỉ dùng một lần. Vui lòng không chia sẻ mã này với bất kỳ ai.`;
  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111827">
      <h2 style="color:#0b173d">Mã đặt lại mật khẩu N&amp;L Store</h2>
      <p>Xin chào,</p>
      <p>Mã xác thực đặt lại mật khẩu của bạn là:</p>
      <p style="font-size:28px;font-weight:800;letter-spacing:6px;color:#0b173d">${code}</p>
      <p>Mã có hiệu lực trong 10 phút và chỉ dùng một lần.</p>
      <p style="color:#b42318;font-weight:700">Vui lòng không chia sẻ mã này với bất kỳ ai.</p>
      <p>Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.</p>
      <p>Trân trọng,<br>N&amp;L Store</p>
    </div>`;
  await mailSender({ to: email, subject, text, html });
}
function normalizePhone(value) {
  const phone = String(value || "").trim().replace(/[\s.-]/g, "").replace(/^\+84/, "0");
  if (!/^0(3|5|7|8|9)\d{8}$/.test(phone)) throw new AppError("Số điện thoại không hợp lệ.", 422, "INVALID_PHONE");
  return phone;
}

function oauthConfig(provider) {
  if (provider === "google") return {
    label: "Google", clientId: appConfig.googleClientId, clientSecret: appConfig.googleClientSecret,
    authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    authorizationParams: state => ({ client_id: appConfig.googleClientId, redirect_uri: appConfig.googleCallbackUrl, response_type: "code", scope: "openid email profile", state, prompt: "select_account" }),
    tokenUrl: "https://oauth2.googleapis.com/token",
    tokenRequest: code => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: appConfig.googleClientId, client_secret: appConfig.googleClientSecret, redirect_uri: appConfig.googleCallbackUrl, grant_type: "authorization_code" }) }),
    profileUrl: token => `https://www.googleapis.com/oauth2/v2/userinfo?access_token=${encodeURIComponent(token)}`,
    mapProfile: p => ({ providerId: String(p.id), email: p.email || null, fullName: p.name || "Khách hàng Google", avatarUrl: p.picture || null })
  };
  if (provider === "facebook") return {
    label: "Facebook", clientId: appConfig.facebookAppId, clientSecret: appConfig.facebookAppSecret,
    authorizationUrl: "https://www.facebook.com/v20.0/dialog/oauth",
    authorizationParams: state => ({ client_id: appConfig.facebookAppId, redirect_uri: appConfig.facebookCallbackUrl, response_type: "code", scope: "email,public_profile", state }),
    tokenUrl: code => `https://graph.facebook.com/v20.0/oauth/access_token?${new URLSearchParams({ client_id: appConfig.facebookAppId, client_secret: appConfig.facebookAppSecret, redirect_uri: appConfig.facebookCallbackUrl, code })}`,
    tokenRequest: code => ({ method: "GET", headers: { Accept: "application/json" }, redirect: "follow", ...(code ? { } : {}) , body: undefined, signal: undefined }),
    profileUrl: token => `https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(token)}`,
    mapProfile: p => ({ providerId: String(p.id), email: p.email || `facebook_${p.id}@facebook.local`, fullName: p.name || "Khách hàng Facebook", avatarUrl: p.picture?.data?.url || null })
  };
  throw new AppError("OAuth provider không hợp lệ.", 400, "INVALID_OAUTH_PROVIDER");
}
