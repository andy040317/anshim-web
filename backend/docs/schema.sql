-- 안심귀갓길 DB 테이블 정의 (backend/app/models.py 에서 자동 생성, 직접 고치지 마세요)

CREATE TABLE batch_runs (
	id SERIAL NOT NULL, 
	job VARCHAR(8) NOT NULL, 
	started_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	ended_at TIMESTAMP WITH TIME ZONE, 
	status VARCHAR(10) NOT NULL, 
	version VARCHAR(30) NOT NULL, 
	message TEXT, 
	PRIMARY KEY (id)
);

CREATE INDEX idx_batch_runs_job_started ON batch_runs (job, started_at);

CREATE TABLE email_codes (
	email VARCHAR(100) NOT NULL, 
	code_hash VARCHAR(64) NOT NULL, 
	sent_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	attempts SMALLINT NOT NULL, 
	verified_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (email)
);

CREATE INDEX idx_email_codes_expires_at ON email_codes (expires_at);

CREATE TABLE facilities (
	id SERIAL NOT NULL, 
	type VARCHAR(6) NOT NULL, 
	name VARCHAR(100), 
	lat FLOAT NOT NULL, 
	lng FLOAT NOT NULL, 
	count SMALLINT NOT NULL, 
	brand VARCHAR(20), 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

CREATE INDEX idx_facilities_type_pos ON facilities (type, lat, lng);

CREATE TABLE users (
	login_id VARCHAR(50) NOT NULL, 
	pw_hash VARCHAR(100) NOT NULL, 
	name VARCHAR(20) NOT NULL, 
	email VARCHAR(100) NOT NULL, 
	location_consent BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (login_id), 
	UNIQUE (email)
);

CREATE TABLE guardians (
	id SERIAL NOT NULL, 
	user_id VARCHAR(50) NOT NULL, 
	name VARCHAR(20) NOT NULL, 
	phone VARCHAR(11) NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_guardians_user_phone UNIQUE (user_id, phone), 
	CONSTRAINT ck_guardians_phone CHECK (phone ~ '^[0-9]{10,11}$'), 
	FOREIGN KEY(user_id) REFERENCES users (login_id) ON DELETE CASCADE
);

CREATE TABLE routes (
	id SERIAL NOT NULL, 
	user_id VARCHAR(50) NOT NULL, 
	origin_lat FLOAT NOT NULL, 
	origin_lng FLOAT NOT NULL, 
	dest_lat FLOAT NOT NULL, 
	dest_lng FLOAT NOT NULL, 
	requested_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	hour SMALLINT NOT NULL, 
	result JSONB NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_routes_hour CHECK (hour BETWEEN 0 AND 23), 
	FOREIGN KEY(user_id) REFERENCES users (login_id) ON DELETE CASCADE
);

CREATE INDEX idx_routes_requested_at ON routes (requested_at);

CREATE INDEX idx_routes_user_requested ON routes (user_id, requested_at DESC);

CREATE TABLE sessions (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(50) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (login_id) ON DELETE CASCADE
);

CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);

CREATE INDEX idx_sessions_user_id ON sessions (user_id);

CREATE TABLE shares (
	id SERIAL NOT NULL, 
	user_id VARCHAR(50) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	type VARCHAR(6) NOT NULL, 
	status VARCHAR(7) NOT NULL, 
	reason VARCHAR(7), 
	started_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE, 
	ended_at TIMESTAMP WITH TIME ZONE, 
	last_lat FLOAT, 
	last_lng FLOAT, 
	last_accuracy REAL, 
	last_at TIMESTAMP WITH TIME ZONE, 
	dest_name VARCHAR(100), 
	dest_lat FLOAT, 
	dest_lng FLOAT, 
	route JSONB, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_shares_type CHECK (type IN ('normal','sos')), 
	CONSTRAINT ck_shares_status CHECK (status IN ('active','ended','expired')), 
	CONSTRAINT ck_shares_reason CHECK (reason IS NULL OR reason IN ('user','arrived','sos')), 
	FOREIGN KEY(user_id) REFERENCES users (login_id) ON DELETE CASCADE, 
	UNIQUE (token_hash)
);

CREATE INDEX idx_shares_active_expires ON shares (expires_at) WHERE status = 'active' AND expires_at IS NOT NULL;

CREATE INDEX idx_shares_ended_at ON shares (ended_at) WHERE ended_at IS NOT NULL;

CREATE INDEX idx_shares_user_status ON shares (user_id, status);

CREATE TABLE share_guardians (
	share_id INTEGER NOT NULL, 
	guardian_id INTEGER NOT NULL, 
	PRIMARY KEY (share_id, guardian_id), 
	FOREIGN KEY(share_id) REFERENCES shares (id) ON DELETE CASCADE, 
	FOREIGN KEY(guardian_id) REFERENCES guardians (id) ON DELETE CASCADE
);

CREATE INDEX idx_share_guardians_guardian ON share_guardians (guardian_id);

CREATE TABLE sos (
	id SERIAL NOT NULL, 
	user_id VARCHAR(50) NOT NULL, 
	share_id INTEGER, 
	lat FLOAT, 
	lng FLOAT, 
	located_at TIMESTAMP WITH TIME ZONE, 
	stale BOOLEAN NOT NULL, 
	share_status VARCHAR(11) NOT NULL, 
	started_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	ended_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_sos_share_status CHECK (share_status IN ('shared','no_guardian')), 
	FOREIGN KEY(user_id) REFERENCES users (login_id) ON DELETE CASCADE, 
	FOREIGN KEY(share_id) REFERENCES shares (id) ON DELETE SET NULL
);

CREATE INDEX idx_sos_ended_at ON sos (ended_at) WHERE ended_at IS NOT NULL;

CREATE INDEX idx_sos_share_id ON sos (share_id) WHERE share_id IS NOT NULL;

CREATE INDEX idx_sos_user_started ON sos (user_id, started_at DESC);
