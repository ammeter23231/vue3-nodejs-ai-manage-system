-- AI反盗用第一阶段：行为日志、用户画像、风险事件三张表
-- 说明：user_id 统一关联业务主键 user.user_id（不是自增 id）

CREATE TABLE IF NOT EXISTS `user_behavior_log` (
  `log_id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '行为日志主键',
  `user_id` BIGINT NOT NULL COMMENT '业务用户ID，关联user.user_id',
  `session_id` VARCHAR(128) NOT NULL COMMENT '会话ID，用于关联同一登录会话',
  `ip_address` VARCHAR(64) NOT NULL COMMENT '请求来源IP',
  `request_path` VARCHAR(255) NOT NULL COMMENT '请求路径',
  `request_method` VARCHAR(16) NOT NULL COMMENT '请求方法 GET/POST/PUT/DELETE',
  `menu_code` VARCHAR(100) DEFAULT NULL COMMENT '菜单编码，对应menu.code',
  `param_length` INT NOT NULL DEFAULT 0 COMMENT '请求参数总长度',
  `param_has_special` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '参数是否包含可疑特殊模式',
  `is_batch_operation` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否批量操作',
  `timestamp` DATETIME NOT NULL COMMENT '行为发生时间，精确到秒',
  PRIMARY KEY (`log_id`),
  KEY `idx_user_time` (`user_id`, `timestamp`),
  KEY `idx_timestamp` (`timestamp`),
  CONSTRAINT `fk_behavior_log_user_id` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户行为日志表';

CREATE TABLE IF NOT EXISTS `user_behavior_profile` (
  `profile_id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '画像主键',
  `user_id` BIGINT NOT NULL COMMENT '业务用户ID，关联user.user_id',
  `login_hour_distribution` JSON NOT NULL COMMENT '24小时操作频次分布数组',
  `common_ip_segments` JSON NOT NULL COMMENT '常用IP前两段，取Top3',
  `hourly_ops_mean` FLOAT NOT NULL DEFAULT 0 COMMENT '每小时平均操作次数',
  `hourly_ops_std` FLOAT NOT NULL DEFAULT 0 COMMENT '每小时操作次数标准差',
  `sensitive_ops_ratio` FLOAT NOT NULL DEFAULT 0 COMMENT '敏感操作占比(type=2)',
  `param_abnormality_baseline` FLOAT NOT NULL DEFAULT 0 COMMENT '参数异常占比基线',
  `baseline_window_days` INT NOT NULL DEFAULT 7 COMMENT '画像基线统计窗口天数',
  `last_updated` DATETIME NOT NULL COMMENT '画像最后更新时间',
  PRIMARY KEY (`profile_id`),
  UNIQUE KEY `uk_behavior_profile_user` (`user_id`),
  KEY `idx_user` (`user_id`),
  CONSTRAINT `fk_behavior_profile_user_id` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户行为画像表';

CREATE TABLE IF NOT EXISTS `risk_event` (
  `event_id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '风险事件主键',
  `user_id` BIGINT NOT NULL COMMENT '业务用户ID，关联user.user_id',
  `risk_score` DECIMAL(5, 2) NOT NULL COMMENT '风险分值',
  `risk_level` ENUM('green', 'yellow', 'orange', 'red') NOT NULL COMMENT '风险等级',
  `trigger_reason` JSON NOT NULL COMMENT '触发原因JSON',
  `action_taken` VARCHAR(64) NOT NULL DEFAULT 'none' COMMENT '处置动作',
  `is_llm_verified` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否经过大模型二次验证',
  `llm_verdict` VARCHAR(255) DEFAULT NULL COMMENT '大模型判定结果',
  `created_at` DATETIME NOT NULL COMMENT '风险事件创建时间',
  PRIMARY KEY (`event_id`),
  KEY `idx_user_time` (`user_id`, `created_at`),
  KEY `idx_level` (`risk_level`, `created_at`),
  CONSTRAINT `fk_risk_event_user_id` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='账号风险事件表';
