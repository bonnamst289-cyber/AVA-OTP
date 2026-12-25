-- AVA OTP — initial relational schema (MySQL 8.0+)
-- All primary keys are application-generated UUIDs unless noted.
-- Monetary values use DECIMAL; credits use DECIMAL(16,4) to support AI token credits.

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 1;

/* ───────────────────────── Identity & access ───────────────────────── */

CREATE TABLE IF NOT EXISTS roles (
  id VARCHAR(32) NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(80) NOT NULL,
  description VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id VARCHAR(32) NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL,
  phone VARCHAR(20) NULL,
  phone_verified_at DATETIME(3) NULL,
  email VARCHAR(254) NULL,
  email_verified_at DATETIME(3) NULL,
  name VARCHAR(120) NOT NULL,
  avatar_url VARCHAR(500) NULL,
  role_id VARCHAR(32) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  google_sub VARCHAR(255) NULL,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_phone (phone),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_google_sub (google_sub),
  KEY idx_users_role (role_id),
  KEY idx_users_status (status),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id CHAR(36) NOT NULL,
  company_name VARCHAR(160) NULL,
  country VARCHAR(80) NULL,
  address VARCHAR(255) NULL,
  preferred_language VARCHAR(5) NOT NULL DEFAULT 'en',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Dhaka',
  metadata JSON NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_sessions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  expires_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expiry (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id CHAR(36) NULL,
  phone VARCHAR(20) NULL,
  method VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  failure_reason VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_login_history_user (user_id, created_at),
  CONSTRAINT fk_login_history_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_challenges (
  id CHAR(36) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  purpose VARCHAR(20) NOT NULL DEFAULT 'login',
  name VARCHAR(120) NULL,
  code_hash CHAR(64) NOT NULL,
  code_nonce INT UNSIGNED NOT NULL DEFAULT 0,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,
  expires_at DATETIME(3) NOT NULL,
  resend_available_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_auth_challenges_phone (phone, created_at),
  KEY idx_auth_challenges_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Developer projects & API keys ───────────────────────── */

CREATE TABLE IF NOT EXISTS projects (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  settings JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY idx_projects_user (user_id, status),
  CONSTRAINT fk_projects_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_domains (
  id CHAR(36) NOT NULL,
  project_id CHAR(36) NOT NULL,
  domain VARCHAR(253) NOT NULL,
  verification_token VARCHAR(80) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  verified_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_project_domains (project_id, domain),
  KEY idx_project_domains_domain (domain),
  CONSTRAINT fk_project_domains_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_keys (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  name VARCHAR(120) NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'secret',
  prefix VARCHAR(16) NOT NULL,
  last_four VARCHAR(4) NOT NULL,
  key_hash CHAR(64) NOT NULL,
  scopes JSON NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  last_used_at DATETIME(3) NULL,
  last_used_ip VARCHAR(64) NULL,
  expires_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_api_keys_hash (key_hash),
  KEY idx_api_keys_user (user_id, status),
  KEY idx_api_keys_project (project_id),
  CONSTRAINT fk_api_keys_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_api_keys_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Catalog: five independent services ───────────────────────── */

CREATE TABLE IF NOT EXISTS services (
  id VARCHAR(32) NOT NULL,
  name_en VARCHAR(100) NOT NULL,
  name_bn VARCHAR(160) NULL,
  tagline_en VARCHAR(255) NULL,
  tagline_bn VARCHAR(400) NULL,
  description_en TEXT NULL,
  description_bn TEXT NULL,
  icon VARCHAR(50) NULL,
  unit_label VARCHAR(40) NOT NULL DEFAULT 'credit',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS packages (
  id CHAR(36) NOT NULL,
  service_id VARCHAR(32) NOT NULL,
  tier VARCHAR(20) NOT NULL,
  name_en VARCHAR(120) NOT NULL,
  name_bn VARCHAR(160) NULL,
  description_en VARCHAR(500) NULL,
  description_bn VARCHAR(600) NULL,
  features JSON NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  purchase_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_packages_service_tier (service_id, tier),
  CONSTRAINT fk_packages_service FOREIGN KEY (service_id) REFERENCES services (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS package_durations (
  id CHAR(36) NOT NULL,
  package_id CHAR(36) NOT NULL,
  duration_months INT NOT NULL,
  price DECIMAL(14,2) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  credits DECIMAL(16,2) NULL,
  usage_limit INT UNSIGNED NULL,
  api_limit INT UNSIGNED NULL,
  rate_limit_per_minute INT UNSIGNED NULL,
  max_projects INT UNSIGNED NULL,
  max_concurrent_jobs INT UNSIGNED NULL,
  token_limit BIGINT UNSIGNED NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  purchase_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_package_duration (package_id, duration_months),
  KEY idx_package_durations_package (package_id),
  CONSTRAINT fk_package_durations_package FOREIGN KEY (package_id) REFERENCES packages (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Subscriptions, balances & credits ───────────────────────── */

CREATE TABLE IF NOT EXISTS subscriptions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  service_id VARCHAR(32) NOT NULL,
  project_id CHAR(36) NULL,
  package_id CHAR(36) NOT NULL,
  package_duration_id CHAR(36) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  amount_paid DECIMAL(14,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  credits_granted DECIMAL(16,2) NOT NULL DEFAULT 0,
  starts_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  auto_renew TINYINT(1) NOT NULL DEFAULT 0,
  superseded_by CHAR(36) NULL,
  cancel_reason VARCHAR(255) NULL,
  cancelled_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_subscriptions_user_service (user_id, service_id, status, expires_at),
  KEY idx_subscriptions_expiry (status, expires_at),
  KEY idx_subscriptions_project (project_id),
  CONSTRAINT fk_subscriptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_subscriptions_service FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT fk_subscriptions_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL,
  CONSTRAINT fk_subscriptions_package FOREIGN KEY (package_id) REFERENCES packages (id),
  CONSTRAINT fk_subscriptions_duration FOREIGN KEY (package_duration_id) REFERENCES package_durations (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_balances (
  user_id CHAR(36) NOT NULL,
  service_id VARCHAR(32) NOT NULL,
  credits_remaining DECIMAL(16,4) NOT NULL DEFAULT 0,
  credits_reserved DECIMAL(16,4) NOT NULL DEFAULT 0,
  credits_used DECIMAL(18,4) NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, service_id),
  CONSTRAINT fk_balances_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_balances_service FOREIGN KEY (service_id) REFERENCES services (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS credit_transactions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  service_id VARCHAR(32) NOT NULL,
  subscription_id CHAR(36) NULL,
  type VARCHAR(24) NOT NULL,
  amount DECIMAL(16,4) NOT NULL,
  balance_after DECIMAL(16,4) NOT NULL,
  description VARCHAR(255) NULL,
  reference_type VARCHAR(40) NULL,
  reference_id VARCHAR(64) NULL,
  idempotency_key VARCHAR(191) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_credit_tx_idempotency (idempotency_key),
  KEY idx_credit_tx_user (user_id, service_id, created_at),
  KEY idx_credit_tx_subscription (subscription_id),
  CONSTRAINT fk_credit_tx_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_credit_tx_service FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT fk_credit_tx_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Payments, invoices, refunds, expenses ───────────────────────── */

CREATE TABLE IF NOT EXISTS payment_transactions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  service_id VARCHAR(32) NOT NULL,
  package_id CHAR(36) NOT NULL,
  package_duration_id CHAR(36) NOT NULL,
  subscription_id CHAR(36) NULL,
  provider VARCHAR(30) NOT NULL,
  provider_invoice_id VARCHAR(191) NULL,
  provider_transaction_id VARCHAR(191) NULL,
  provider_payload JSON NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  amount DECIMAL(14,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  fee DECIMAL(14,2) NULL,
  charged_amount DECIMAL(14,2) NULL,
  payment_method VARCHAR(60) NULL,
  sender_number VARCHAR(30) NULL,
  checkout_url TEXT NULL,
  payment_mode VARCHAR(16) NOT NULL DEFAULT 'new',
  idempotency_key VARCHAR(128) NULL,
  metadata JSON NULL,
  failure_reason VARCHAR(500) NULL,
  paid_at DATETIME(3) NULL,
  verified_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_provider_invoice (provider, provider_invoice_id),
  UNIQUE KEY uq_payment_user_idempotency (user_id, idempotency_key),
  KEY idx_payment_user (user_id, status, created_at),
  KEY idx_payment_status (status, created_at),
  CONSTRAINT fk_payment_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_service FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT fk_payment_package FOREIGN KEY (package_id) REFERENCES packages (id),
  CONSTRAINT fk_payment_duration FOREIGN KEY (package_duration_id) REFERENCES package_durations (id),
  CONSTRAINT fk_payment_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  payment_transaction_id CHAR(36) NOT NULL,
  invoice_number VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'paid',
  subtotal DECIMAL(14,2) NOT NULL,
  total DECIMAL(14,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  line_items JSON NULL,
  issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  paid_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoices_number (invoice_number),
  UNIQUE KEY uq_invoices_payment (payment_transaction_id),
  KEY idx_invoices_user (user_id, created_at),
  CONSTRAINT fk_invoices_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_invoices_payment FOREIGN KEY (payment_transaction_id) REFERENCES payment_transactions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refund_records (
  id CHAR(36) NOT NULL,
  payment_transaction_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  provider_refund_id VARCHAR(191) NULL,
  failure_reason VARCHAR(500) NULL,
  created_by CHAR(36) NULL,
  processed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_refunds_payment (payment_transaction_id),
  KEY idx_refunds_user (user_id),
  CONSTRAINT fk_refunds_payment FOREIGN KEY (payment_transaction_id) REFERENCES payment_transactions (id),
  CONSTRAINT fk_refunds_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expense_records (
  id CHAR(36) NOT NULL,
  category VARCHAR(30) NOT NULL,
  provider VARCHAR(60) NULL,
  reference_type VARCHAR(40) NULL,
  reference_id VARCHAR(64) NULL,
  amount DECIMAL(14,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  description VARCHAR(500) NULL,
  incurred_at DATETIME(3) NOT NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_expenses_category (category, incurred_at),
  CONSTRAINT fk_expenses_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── OTP requests & provider logs ───────────────────────── */

CREATE TABLE IF NOT EXISTS otp_requests (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  service_id VARCHAR(32) NOT NULL,
  channel VARCHAR(20) NOT NULL,
  recipient VARCHAR(254) NOT NULL,
  purpose VARCHAR(120) NULL,
  code_hash CHAR(64) NOT NULL,
  code_nonce INT UNSIGNED NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,
  resend_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  resend_available_at DATETIME(3) NOT NULL,
  last_sent_at DATETIME(3) NULL,
  provider_request_id VARCHAR(191) NULL,
  provider_status VARCHAR(80) NULL,
  idempotency_key VARCHAR(191) NULL,
  metadata JSON NULL,
  error_code VARCHAR(80) NULL,
  error_message VARCHAR(500) NULL,
  reserved_credits DECIMAL(16,4) NOT NULL DEFAULT 0,
  verified_at DATETIME(3) NULL,
  consumed_at DATETIME(3) NULL,
  billed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_otp_user_idempotency (user_id, idempotency_key),
  KEY idx_otp_user_service (user_id, service_id, created_at),
  KEY idx_otp_project (project_id, created_at),
  KEY idx_otp_recipient (recipient, service_id, created_at),
  KEY idx_otp_status (status, expires_at),
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_otp_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL,
  CONSTRAINT fk_otp_service FOREIGN KEY (service_id) REFERENCES services (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  otp_request_id CHAR(36) NOT NULL,
  attempt_no TINYINT UNSIGNED NOT NULL,
  success TINYINT(1) NOT NULL DEFAULT 0,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_otp_attempts_request (otp_request_id, created_at),
  CONSTRAINT fk_otp_attempts_request FOREIGN KEY (otp_request_id) REFERENCES otp_requests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  otp_request_id CHAR(36) NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  recipient_masked VARCHAR(254) NOT NULL,
  subject VARCHAR(255) NULL,
  provider VARCHAR(40) NOT NULL,
  provider_message_id VARCHAR(255) NULL,
  status VARCHAR(20) NOT NULL,
  error_code VARCHAR(80) NULL,
  error_message VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_email_logs_user (user_id, created_at),
  KEY idx_email_logs_request (otp_request_id),
  CONSTRAINT fk_email_logs_request FOREIGN KEY (otp_request_id) REFERENCES otp_requests (id) ON DELETE SET NULL,
  CONSTRAINT fk_email_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  otp_request_id CHAR(36) NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  recipient_masked VARCHAR(40) NOT NULL,
  sender_id VARCHAR(40) NULL,
  provider VARCHAR(40) NOT NULL,
  provider_message_id VARCHAR(255) NULL,
  status VARCHAR(20) NOT NULL,
  error_code VARCHAR(80) NULL,
  error_message VARCHAR(500) NULL,
  segments TINYINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_sms_logs_user (user_id, created_at),
  KEY idx_sms_logs_request (otp_request_id),
  CONSTRAINT fk_sms_logs_request FOREIGN KEY (otp_request_id) REFERENCES otp_requests (id) ON DELETE SET NULL,
  CONSTRAINT fk_sms_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Bulk calling & compliance ───────────────────────── */

CREATE TABLE IF NOT EXISTS campaign_assets (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  data LONGBLOB NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_campaign_assets_user (user_id, created_at),
  CONSTRAINT fk_campaign_assets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bulk_campaigns (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  name VARCHAR(160) NOT NULL,
  campaign_type VARCHAR(24) NOT NULL DEFAULT 'promotional',
  asset_id CHAR(36) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  scheduled_at DATETIME(3) NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Dhaka',
  quiet_hours_start TIME NULL,
  quiet_hours_end TIME NULL,
  max_retries TINYINT UNSIGNED NOT NULL DEFAULT 2,
  max_concurrent SMALLINT UNSIGNED NOT NULL DEFAULT 5,
  consent_confirmed TINYINT(1) NOT NULL DEFAULT 0,
  consent_text VARCHAR(500) NULL,
  total_contacts INT UNSIGNED NOT NULL DEFAULT 0,
  processed_contacts INT UNSIGNED NOT NULL DEFAULT 0,
  completed_calls INT UNSIGNED NOT NULL DEFAULT 0,
  failed_calls INT UNSIGNED NOT NULL DEFAULT 0,
  billable_calls INT UNSIGNED NOT NULL DEFAULT 0,
  started_at DATETIME(3) NULL,
  paused_at DATETIME(3) NULL,
  completed_at DATETIME(3) NULL,
  cancelled_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_campaigns_user (user_id, status, created_at),
  KEY idx_campaigns_schedule (status, scheduled_at),
  CONSTRAINT fk_campaigns_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_campaigns_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL,
  CONSTRAINT fk_campaigns_asset FOREIGN KEY (asset_id) REFERENCES campaign_assets (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campaign_contacts (
  id CHAR(36) NOT NULL,
  campaign_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(160) NULL,
  phone VARCHAR(20) NOT NULL,
  consent_status VARCHAR(20) NOT NULL DEFAULT 'unknown',
  consent_source VARCHAR(255) NULL,
  consent_at DATETIME(3) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_campaign_contact_phone (campaign_id, phone),
  KEY idx_campaign_contacts_status (campaign_id, status),
  CONSTRAINT fk_campaign_contacts_campaign FOREIGN KEY (campaign_id) REFERENCES bulk_campaigns (id) ON DELETE CASCADE,
  CONSTRAINT fk_campaign_contacts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS voice_call_logs (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  otp_request_id CHAR(36) NULL,
  campaign_id CHAR(36) NULL,
  campaign_contact_id CHAR(36) NULL,
  call_type VARCHAR(20) NOT NULL,
  recipient_masked VARCHAR(40) NOT NULL,
  provider VARCHAR(40) NOT NULL,
  provider_call_id VARCHAR(191) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  duration_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  billable TINYINT(1) NOT NULL DEFAULT 0,
  provider_cost DECIMAL(12,4) NULL,
  error_code VARCHAR(80) NULL,
  error_message VARCHAR(500) NULL,
  provider_payload JSON NULL,
  initiated_at DATETIME(3) NULL,
  answered_at DATETIME(3) NULL,
  ended_at DATETIME(3) NULL,
  billed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_voice_calls_user (user_id, created_at),
  KEY idx_voice_calls_campaign (campaign_id, status),
  KEY idx_voice_calls_otp (otp_request_id),
  KEY idx_voice_calls_provider (provider, provider_call_id),
  CONSTRAINT fk_voice_calls_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_voice_calls_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL,
  CONSTRAINT fk_voice_calls_otp FOREIGN KEY (otp_request_id) REFERENCES otp_requests (id) ON DELETE SET NULL,
  CONSTRAINT fk_voice_calls_campaign FOREIGN KEY (campaign_id) REFERENCES bulk_campaigns (id) ON DELETE SET NULL,
  CONSTRAINT fk_voice_calls_contact FOREIGN KEY (campaign_contact_id) REFERENCES campaign_contacts (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campaign_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  campaign_id CHAR(36) NOT NULL,
  level VARCHAR(16) NOT NULL DEFAULT 'info',
  event VARCHAR(60) NOT NULL,
  message VARCHAR(500) NULL,
  metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_campaign_logs_campaign (campaign_id, created_at),
  CONSTRAINT fk_campaign_logs_campaign FOREIGN KEY (campaign_id) REFERENCES bulk_campaigns (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suppression_list (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  reason VARCHAR(30) NOT NULL DEFAULT 'opt_out',
  source VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppression_user_phone (user_id, phone),
  CONSTRAINT fk_suppression_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Providers ───────────────────────── */

CREATE TABLE IF NOT EXISTS provider_accounts (
  id CHAR(36) NOT NULL,
  provider_type VARCHAR(24) NOT NULL,
  provider_key VARCHAR(60) NOT NULL,
  name VARCHAR(120) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'configuration_required',
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  config_encrypted TEXT NULL,
  config_public JSON NULL,
  last_health_status VARCHAR(20) NULL,
  last_health_message VARCHAR(500) NULL,
  last_checked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_provider_type_key (provider_type, provider_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS provider_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider_account_id CHAR(36) NULL,
  provider_type VARCHAR(24) NOT NULL,
  provider_key VARCHAR(60) NULL,
  event_type VARCHAR(50) NOT NULL,
  reference_id VARCHAR(64) NULL,
  status VARCHAR(20) NOT NULL,
  message VARCHAR(500) NULL,
  payload JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_provider_events_type (provider_type, created_at),
  CONSTRAINT fk_provider_events_account FOREIGN KEY (provider_account_id) REFERENCES provider_accounts (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── AI chatbot ───────────────────────── */

CREATE TABLE IF NOT EXISTS chatbot_projects (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  domain VARCHAR(253) NULL,
  domain_verified TINYINT(1) NOT NULL DEFAULT 0,
  verification_token VARCHAR(80) NULL,
  widget_key_id CHAR(36) NULL,
  api_key_id CHAR(36) NULL,
  system_prompt TEXT NULL,
  welcome_message VARCHAR(500) NULL,
  language VARCHAR(10) NOT NULL DEFAULT 'auto',
  primary_color VARCHAR(7) NOT NULL DEFAULT '#0f766e',
  position VARCHAR(20) NOT NULL DEFAULT 'bottom-right',
  theme VARCHAR(10) NOT NULL DEFAULT 'light',
  avatar_url VARCHAR(500) NULL,
  widget_title VARCHAR(80) NOT NULL DEFAULT 'AVA Assistant',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  handover_enabled TINYINT(1) NOT NULL DEFAULT 1,
  handover_keyword VARCHAR(60) NULL,
  max_context_messages SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_chatbots_user (user_id, status),
  KEY idx_chatbots_project (project_id),
  KEY idx_chatbots_widget_key (widget_key_id),
  CONSTRAINT fk_chatbots_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_chatbots_project FOREIGN KEY (project_id) REFERENCES projects (id),
  CONSTRAINT fk_chatbots_widget_key FOREIGN KEY (widget_key_id) REFERENCES api_keys (id) ON DELETE SET NULL,
  CONSTRAINT fk_chatbots_api_key FOREIGN KEY (api_key_id) REFERENCES api_keys (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chatbot_knowledge (
  id CHAR(36) NOT NULL,
  chatbot_id CHAR(36) NOT NULL,
  question VARCHAR(500) NOT NULL,
  answer TEXT NOT NULL,
  language VARCHAR(10) NOT NULL DEFAULT 'en',
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_knowledge_chatbot (chatbot_id, status, sort_order),
  CONSTRAINT fk_knowledge_chatbot FOREIGN KEY (chatbot_id) REFERENCES chatbot_projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chatbot_documents (
  id CHAR(36) NOT NULL,
  chatbot_id CHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  content_text MEDIUMTEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ready',
  error_message VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_documents_chatbot (chatbot_id, status),
  CONSTRAINT fk_documents_chatbot FOREIGN KEY (chatbot_id) REFERENCES chatbot_projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chatbot_conversations (
  id CHAR(36) NOT NULL,
  chatbot_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  visitor_id VARCHAR(80) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  language VARCHAR(10) NOT NULL DEFAULT 'en',
  page_url VARCHAR(500) NULL,
  ip_hash CHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  message_count INT UNSIGNED NOT NULL DEFAULT 0,
  handed_over_at DATETIME(3) NULL,
  last_message_at DATETIME(3) NULL,
  closed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_conversations_chatbot (chatbot_id, last_message_at),
  KEY idx_conversations_user (user_id, status),
  CONSTRAINT fk_conversations_chatbot FOREIGN KEY (chatbot_id) REFERENCES chatbot_projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_conversations_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chatbot_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id CHAR(36) NOT NULL,
  role VARCHAR(16) NOT NULL,
  content TEXT NOT NULL,
  provider VARCHAR(30) NULL,
  model VARCHAR(80) NULL,
  prompt_tokens INT UNSIGNED NULL,
  completion_tokens INT UNSIGNED NULL,
  credits_used DECIMAL(12,4) NULL,
  latency_ms INT UNSIGNED NULL,
  metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_messages_conversation (conversation_id, id),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES chatbot_conversations (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chatbot_usage (
  id CHAR(36) NOT NULL,
  chatbot_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  conversation_id CHAR(36) NULL,
  provider VARCHAR(30) NOT NULL,
  model VARCHAR(80) NOT NULL,
  prompt_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  completion_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  total_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  credits_used DECIMAL(12,4) NOT NULL DEFAULT 0,
  cost_usd DECIMAL(12,6) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_chatbot_usage_chatbot (chatbot_id, created_at),
  KEY idx_chatbot_usage_user (user_id, created_at),
  CONSTRAINT fk_chatbot_usage_chatbot FOREIGN KEY (chatbot_id) REFERENCES chatbot_projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_chatbot_usage_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_chatbot_usage_conversation FOREIGN KEY (conversation_id) REFERENCES chatbot_conversations (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Usage, support & notifications ───────────────────────── */

CREATE TABLE IF NOT EXISTS usage_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  service_id VARCHAR(32) NOT NULL,
  subscription_id CHAR(36) NULL,
  quantity DECIMAL(16,4) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  credits_used DECIMAL(16,4) NOT NULL DEFAULT 0,
  revenue_amount DECIMAL(14,4) NULL,
  provider_cost DECIMAL(14,4) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  reference_type VARCHAR(40) NULL,
  reference_id VARCHAR(64) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_usage_user_service (user_id, service_id, occurred_at),
  KEY idx_usage_reference (reference_type, reference_id),
  CONSTRAINT fk_usage_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_usage_service FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT fk_usage_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_tickets (
  id CHAR(36) NOT NULL,
  ticket_number VARCHAR(24) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  subject VARCHAR(200) NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  priority VARCHAR(16) NOT NULL DEFAULT 'normal',
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  source VARCHAR(20) NOT NULL DEFAULT 'developer',
  assigned_to CHAR(36) NULL,
  ai_summary VARCHAR(1000) NULL,
  error_code VARCHAR(80) NULL,
  resolved_at DATETIME(3) NULL,
  closed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_support_ticket_number (ticket_number),
  KEY idx_tickets_user (user_id, created_at),
  KEY idx_tickets_status (status, priority, updated_at),
  KEY idx_tickets_assignee (assigned_to),
  CONSTRAINT fk_tickets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_tickets_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL,
  CONSTRAINT fk_tickets_assignee FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_id CHAR(36) NOT NULL,
  sender_id CHAR(36) NULL,
  sender_type VARCHAR(16) NOT NULL,
  body TEXT NOT NULL,
  is_internal TINYINT(1) NOT NULL DEFAULT 0,
  attachment_name VARCHAR(255) NULL,
  attachment_mime VARCHAR(100) NULL,
  attachment_size INT UNSIGNED NULL,
  attachment_data LONGBLOB NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_support_messages_ticket (ticket_id, created_at),
  CONSTRAINT fk_support_messages_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets (id) ON DELETE CASCADE,
  CONSTRAINT fk_support_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(1000) NULL,
  link VARCHAR(500) NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_notifications_user (user_id, read_at, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Webhooks ───────────────────────── */

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  url VARCHAR(1000) NOT NULL,
  description VARCHAR(255) NULL,
  secret_encrypted TEXT NOT NULL,
  secret_last_four VARCHAR(4) NOT NULL,
  events JSON NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  last_success_at DATETIME(3) NULL,
  last_failure_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_webhooks_user (user_id, status),
  CONSTRAINT fk_webhooks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_webhooks_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id CHAR(36) NOT NULL,
  endpoint_id CHAR(36) NOT NULL,
  event_id CHAR(36) NOT NULL,
  event_type VARCHAR(60) NOT NULL,
  payload JSON NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  response_status INT NULL,
  response_body VARCHAR(1000) NULL,
  last_error VARCHAR(500) NULL,
  next_attempt_at DATETIME(3) NULL,
  delivered_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_webhook_delivery (endpoint_id, event_id),
  KEY idx_webhook_deliveries_status (status, next_attempt_at),
  CONSTRAINT fk_webhook_deliveries_endpoint FOREIGN KEY (endpoint_id) REFERENCES webhook_endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ───────────────────────── Queue, audit, settings & content ───────────────────────── */

CREATE TABLE IF NOT EXISTS queue_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  queue VARCHAR(24) NOT NULL,
  job_type VARCHAR(60) NOT NULL,
  payload JSON NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  priority TINYINT NOT NULL DEFAULT 5,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,
  available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  locked_at DATETIME(3) NULL,
  locked_by VARCHAR(80) NULL,
  last_error VARCHAR(1000) NULL,
  idempotency_key VARCHAR(191) NULL,
  completed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_queue_idempotency (idempotency_key),
  KEY idx_queue_claim (queue, status, available_at, priority),
  KEY idx_queue_lock (status, locked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id CHAR(36) NULL,
  actor_role VARCHAR(40) NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NULL,
  entity_id VARCHAR(64) NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_audit_user (user_id, created_at),
  KEY idx_audit_action (action, created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(100) NOT NULL,
  value_json JSON NOT NULL,
  is_secret TINYINT(1) NOT NULL DEFAULT 0,
  description VARCHAR(255) NULL,
  updated_by CHAR(36) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_content (
  id CHAR(36) NOT NULL,
  slug VARCHAR(120) NOT NULL,
  title VARCHAR(200) NOT NULL,
  content JSON NULL,
  meta_title VARCHAR(200) NULL,
  meta_description VARCHAR(400) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'published',
  updated_by CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_site_content_slug (slug),
  CONSTRAINT fk_site_content_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
  id CHAR(36) NOT NULL,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(160) NOT NULL,
  excerpt VARCHAR(500) NULL,
  body MEDIUMTEXT NOT NULL,
  category VARCHAR(30) NOT NULL DEFAULT 'announcement',
  status VARCHAR(16) NOT NULL DEFAULT 'draft',
  published_at DATETIME(3) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_announcements_slug (slug),
  KEY idx_announcements_status (status, published_at),
  CONSTRAINT fk_announcements_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contact_messages (
  id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  phone VARCHAR(30) NULL,
  subject VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'new',
  ip_address VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_contact_messages_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS faqs (
  id CHAR(36) NOT NULL,
  question VARCHAR(500) NOT NULL,
  answer TEXT NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'general',
  language VARCHAR(5) NOT NULL DEFAULT 'en',
  sort_order INT NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'published',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_faqs_category (category, language, status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key VARCHAR(191) NOT NULL,
  counter INT UNSIGNED NOT NULL DEFAULT 1,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (bucket_key),
  KEY idx_rate_limits_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
