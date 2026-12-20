# KIYOVN Enterprise Platform

Hệ sinh thái quản trị doanh nghiệp toàn diện với kiến trúc phân tách rõ ràng giữa **Backend API** và **Frontend Web**.

---

## 📁 Cấu trúc thư mục

```
├── api/                  # Backend REST API (Node.js HTTP Server, SQLite/PostgreSQL)
│   ├── index.mjs         # Entry point & API routes (/api/v1)
│   ├── db.mjs            # Database engine (Dual-database: SQLite / PostgreSQL)
│   ├── crypto.mjs        # AES-256-CBC, Blind Indexing & Passwords
│   ├── logger.mjs        # Structured logging
│   ├── serializers.mjs   # Data masking & sanitization
│   ├── scripts/          # Database migrations & utilities
│   ├── Dockerfile        # Container build cho API
│   ├── package.json      # Backend dependencies (pg, puppeteer)
│   └── .env.example      # Cấu hình môi trường API
│
├── web/                  # Frontend Web Application (React 18, Vite, TypeScript)
│   ├── src/              # React components, custom-ui, document engine, eKYC
│   ├── public/           # Static assets
│   ├── index.html        # Entry HTML
│   ├── vite.config.ts    # Vite config with API proxy
│   ├── tailwind.config.js# Tailwind CSS styling
│   ├── nginx.conf        # Production Nginx reverse proxy
│   ├── Dockerfile        # Container build cho Frontend
│   ├── package.json      # Frontend dependencies
│   └── .env.example      # Cấu hình môi trường Web (VITE_API_URL)
│
├── docs/                 # Tài liệu kỹ thuật chuyên sâu
├── docker-compose.yml    # Docker Compose chạy đồng bộ Postgres + API + Web
└── README.md
```

---

## 🚀 Hướng dẫn khởi chạy

### 1. Khởi chạy độc lập bằng Node.js & Vite (Development)

#### Backend API:
```bash
cd api
npm install
cp .env.example .env
npm run dev
# API server lắng nghe tại http://localhost:3001
```

#### Frontend Web:
```bash
cd web
npm install
cp .env.example .env
npm run dev
# Web app chạy tại http://localhost:3011
```

---

### 2. Khởi chạy toàn bộ hệ thống bằng Docker Compose (Production / Staging)

Chạy từ thư mục `legacy`. Cấu hình `JWT_SECRET` và `PGPASSWORD` trong môi trường của Compose. Với volume cũ, dùng đúng mật khẩu của vai trò PostgreSQL hiện có. Đặt biến mới không đổi mật khẩu của cơ sở dữ liệu đã tạo. Compose dùng các biến PG riêng để hỗ trợ mật khẩu có ký tự đặc biệt.

Trước khi cập nhật bản cũ, sao lưu PostgreSQL, volume `kiyovn-data` và kiểm tra thư mục `/app/data` trong container cũ. Đối chiếu tệp tải lên, khóa đang sử dụng và mọi sổ SQLite cũ trước khi thay container. Bản mới dùng `/data` trên volume. Không tự gộp hai sổ. Nếu cần khôi phục, giữ nguyên bản sao và dùng lại đúng phiên bản ứng dụng, cơ sở dữ liệu, tệp và khóa tương ứng.

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

Hai Dockerfile cần ngữ cảnh `legacy` để có `shared`. Kiểm tra nhật ký kết nối PostgreSQL, sức khỏe API qua `http://localhost:8080/api/v1/health` và đối chiếu sổ trước khi cho ghi. API ở `backend:3001` trong mạng Compose. Web ở `http://localhost:8080`. PostgreSQL được ánh xạ cổng 5432.

Khi chọn PostgreSQL hoặc chạy production, lỗi kết nối làm API dừng để tránh mở sổ khác. Muốn vận hành độc lập bằng SQLite phải chọn rõ `USE_SQLITE=true` trong môi trường tiến trình API và xác minh đường dẫn dữ liệu. Compose này dùng PostgreSQL.
