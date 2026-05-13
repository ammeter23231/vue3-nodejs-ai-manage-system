-- 账号安全模块 DDL + 菜单（按需执行；menu 表含自增 id 与业务 menu_id）

-- user.security_settings（若已存在列会报错，可忽略）
ALTER TABLE `user`
  ADD COLUMN `security_settings` JSON NULL
  COMMENT 'AI监测与提醒等安全偏好'
  AFTER `avatar`;

CREATE TABLE IF NOT EXISTS `user_security_settings` (
  `user_id` BIGINT NOT NULL COMMENT '业务用户ID，关联 user.user_id',
  `ai_monitoring_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `alert_level` VARCHAR(32) NOT NULL DEFAULT 'high_risk_lock' COMMENT 'record_only|high_risk_lock|all_notify',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_user_security_settings_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户安全设置（与 user.security_settings 二选一由程序兼容）';

CREATE TABLE IF NOT EXISTS `user_login_log` (
  `log_id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT NOT NULL COMMENT '业务用户ID',
  `login_time` DATETIME NOT NULL,
  `ip_address` VARCHAR(64) NOT NULL DEFAULT '',
  `user_agent` VARCHAR(512) NOT NULL DEFAULT '',
  `is_abnormal` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`log_id`),
  KEY `idx_user_login_time` (`user_id`, `login_time`),
  CONSTRAINT `fk_user_login_log_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户登录历史';

-- 菜单（避免重复插入）
INSERT INTO `menu` (`menu_id`, `pid`, `name`, `code`, `to_code`, `type`, `status`, `level`, `select`)
SELECT 200000, 7, '账号安全', 'AccountSecurity', '', 1, '', 3, 0
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `menu_id` = 200000);

INSERT INTO `menu` (`menu_id`, `pid`, `name`, `code`, `to_code`, `type`, `status`, `level`, `select`)
SELECT 200001, 200000, '安全概览', 'SecurityOverview', '', 1, '', 4, 0
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `menu_id` = 200001);

INSERT INTO `menu` (`menu_id`, `pid`, `name`, `code`, `to_code`, `type`, `status`, `level`, `select`)
SELECT 200002, 200000, '风险事件日志', 'RiskEventLog', '', 1, '', 4, 0
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `menu_id` = 200002);

INSERT INTO `menu` (`menu_id`, `pid`, `name`, `code`, `to_code`, `type`, `status`, `level`, `select`)
SELECT 200003, 200000, '登录历史', 'LoginHistory', '', 1, '', 4, 0
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `menu_id` = 200003);

INSERT INTO `menu` (`menu_id`, `pid`, `name`, `code`, `to_code`, `type`, `status`, `level`, `select`)
SELECT 200004, 200000, '安全设置', 'SecuritySettings', '', 1, '', 4, 0
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `menu_id` = 200004);

INSERT INTO `menu` (`menu_id`, `pid`, `name`, `code`, `to_code`, `type`, `status`, `level`, `select`)
SELECT 200005, 200000, '管理员安全监控', 'AdminSecurityMonitor', '', 1, '', 4, 0
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `menu_id` = 200005);

-- 超级管理员授权
INSERT INTO `role_menu` (`role_id`, `menu_id`)
SELECT 1, 200000 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `role_menu` WHERE `role_id` = 1 AND `menu_id` = 200000);
INSERT INTO `role_menu` (`role_id`, `menu_id`)
SELECT 1, 200001 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `role_menu` WHERE `role_id` = 1 AND `menu_id` = 200001);
INSERT INTO `role_menu` (`role_id`, `menu_id`)
SELECT 1, 200002 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `role_menu` WHERE `role_id` = 1 AND `menu_id` = 200002);
INSERT INTO `role_menu` (`role_id`, `menu_id`)
SELECT 1, 200003 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `role_menu` WHERE `role_id` = 1 AND `menu_id` = 200003);
INSERT INTO `role_menu` (`role_id`, `menu_id`)
SELECT 1, 200004 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `role_menu` WHERE `role_id` = 1 AND `menu_id` = 200004);
INSERT INTO `role_menu` (`role_id`, `menu_id`)
SELECT 1, 200005 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `role_menu` WHERE `role_id` = 1 AND `menu_id` = 200005);
