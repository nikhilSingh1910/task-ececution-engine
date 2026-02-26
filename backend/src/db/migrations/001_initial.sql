CREATE DATABASE IF NOT EXISTS task_engine;
USE task_engine;

CREATE TABLE IF NOT EXISTS tasks (
    id              CHAR(36) PRIMARY KEY,
    type            VARCHAR(50) NOT NULL,
    status          ENUM('pending','running','completed','failed','cancelled','dead_lettered') NOT NULL DEFAULT 'pending',
    priority        TINYINT UNSIGNED NOT NULL DEFAULT 3,
    payload         JSON NOT NULL,
    result          JSON DEFAULT NULL,
    progress        TINYINT UNSIGNED NOT NULL DEFAULT 0,
    client_id       VARCHAR(64) NOT NULL,
    retry_count     TINYINT UNSIGNED NOT NULL DEFAULT 0,
    max_retries     TINYINT UNSIGNED NOT NULL DEFAULT 3,
    worker_id       VARCHAR(36) DEFAULT NULL,
    error_message   TEXT DEFAULT NULL,
    created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    started_at      TIMESTAMP(3) DEFAULT NULL,
    completed_at    TIMESTAMP(3) DEFAULT NULL,
    updated_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_status_priority (status, priority DESC),
    INDEX idx_client_status (client_id, status, priority DESC),
    INDEX idx_type (type),
    INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dead_letter_queue (
    id                  CHAR(36) PRIMARY KEY,
    task_id             CHAR(36) NOT NULL,
    type                VARCHAR(50) NOT NULL,
    payload             JSON NOT NULL,
    client_id           VARCHAR(64) NOT NULL,
    error_message       TEXT,
    retry_history       JSON,
    original_priority   TINYINT UNSIGNED NOT NULL,
    original_created_at TIMESTAMP(3) NOT NULL,
    dead_lettered_at    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_dlq_client (client_id),
    INDEX idx_dlq_task_id (task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS api_keys (
    api_key     VARCHAR(64) PRIMARY KEY,
    client_name VARCHAR(100) NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO api_keys (api_key, client_name) VALUES
    ('client-alpha-key-001', 'Alpha Corp'),
    ('client-beta-key-002', 'Beta Systems'),
    ('client-gamma-key-003', 'Gamma Analytics'),
    ('client-delta-key-004', 'Delta Robotics'),
    ('client-test-key-999', 'Test Client');
