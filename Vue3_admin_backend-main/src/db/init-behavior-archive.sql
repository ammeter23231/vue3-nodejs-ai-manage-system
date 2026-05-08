-- 行为日志归档表（温数据 91-180 天）
CREATE TABLE IF NOT EXISTS `user_behavior_log_archive` (
  `log_id` BIGINT NOT NULL COMMENT '原行为日志主键',
  `user_id` BIGINT NOT NULL COMMENT '业务用户ID，关联user.user_id',
  `session_id` VARCHAR(128) NOT NULL COMMENT '会话ID',
  `ip_address` VARCHAR(64) NOT NULL COMMENT '请求来源IP',
  `request_path` VARCHAR(255) NOT NULL COMMENT '请求路径',
  `request_method` VARCHAR(16) NOT NULL COMMENT '请求方法',
  `menu_code` VARCHAR(100) DEFAULT NULL COMMENT '菜单编码',
  `param_length` INT NOT NULL DEFAULT 0 COMMENT '参数总长度',
  `param_has_special` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '参数是否含特殊模式',
  `is_batch_operation` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否批量操作',
  `timestamp` DATETIME NOT NULL COMMENT '行为时间',
  PRIMARY KEY (`log_id`),
  KEY `idx_archive_timestamp` (`timestamp`),
  KEY `idx_archive_user_time` (`user_id`, `timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户行为日志归档表';
