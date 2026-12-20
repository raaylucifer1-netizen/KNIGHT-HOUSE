# KNIGHT (formerly `warehouse-os`) — Product Decisions & Prompt Log

This document tracks all product requirements, user prompts, architectural decisions, and constraints from the beginning of development.

---

## 1. Initial Baseline (Module A: WMS)
- **Stack**: Next.js 15 (App Router + Tailwind CSS), FastAPI (Python), Supabase (PostgreSQL + Auth + RLS + Realtime).
- **Roles**: `supervisor` (Floor Entry), `manager` (Operations & SKUs), `owner` (Executive & Audit).
- **Core Rule**: Append-only immutable `stock_ledger` (`IN`, `OUT`, `DAMAGE`, `ADJUSTMENT`) with PostgreSQL trigger `process_stock_ledger()` atomically updating `current_stock` and blocking negative stock.
- **Offline Support**: `localStorage` transaction queue (`client_txn_id` idempotency) for floor entries when network drops.
- **Migration**: `supabase/migrations/001_init_wms.sql`, `supabase/seed.sql`.

---

## 2. DMart-Style Retail & Warehouse Vision
- **User Decision**: Build a complete retail chain system (like DMart) covering:
  1. **Warehouses** (bulk inward from suppliers, stock tracking, outward dispatch).
  2. **Stores** (receiving stock from warehouses, store-level inventory).
  3. **Customer Billing / POS** (customers buying at stores, generating bills, full sales data).
  4. **One-Scan Product Details** (all product details stored so a single scan reveals everything).

---

## 3. Mobile Camera Barcode Scan & Unlimited Categories
- **User Decision**:
  - Instead of USB barcode guns, use **mobile phone camera** in the browser (`html5-qrcode`) for barcode scanning.
  - Allow adding **unlimited custom categories** per business/store (`categories` table + inline `+ Add Category` & delete in `MaterialModal`).
  - Use **Cloudflare Tunnel** (`cloudflared`) for HTTPS mobile access during development before deploying to Vercel.
  - Add **Retry Camera** option and stable camera lifecycle when camera permissions/hardware fail.
- **Technical Choice**: Added Next.js `rewrites()` in `frontend/next.config.mjs` to proxy `/api/*` to `127.0.0.1:8000/api/*` so a single Cloudflare Tunnel serves both frontend and backend over HTTPS without CORS or mixed-content issues.
- **Migration**: `supabase/migrations/002_categories_and_barcode.sql`.

---

## 4. Stores & Warehouse-to-Store Stock Transfers
- **User Decision**: Support both **Warehouses** and **Stores** (`location_type: 'warehouse' | 'store'`), with `DISPATCHED` → `RECEIVED` stock transfers (`TRANSFER_OUT` / `TRANSFER_IN`).
- **Implementation**: Owner can create Warehouses & Stores via `LocationsModal`; Manager/Owner can dispatch stock to stores and destination stores can receive stock via `TransfersPanel`.
- **Migration**: `supabase/migrations/003_stores_and_transfers.sql`.

---

## 5. Rebrand to KNIGHT, Minimalist UI & Store POS
- **User Decision**:
  - Rename application to **KNIGHT**.
  - Keep UI **clean, minimalist, and dark-themed**.
  - Build **Store POS** (`/pos`) for customer billing with barcode scan, cart, discount, payment mode (`UPI`, `CASH`, `CARD`), and `SALE` ledger deduction.
- **Migration**: `supabase/migrations/004_store_pos.sql`.

---

## 6. End-to-End Pricing, Margin Tracking & Visibility Constraints
- **User Decision**:
  - Track **Cost Price (CP)**, **MRP**, **Selling Price (SP)**, **Discount from MRP**, and **Profit** across all levels:
    - Product Master (`materials.cost_price`, `mrp`, `selling_price`).
    - Stock Inward (`stock_ledger.unit_cost`).
    - Store POS (`sales_items.cost_price`, `mrp`, `unit_price`, `discount_amount`, `profit`).
  - **Strict Visibility Constraint**: Hide pricing wherever it is not required:
    - **Supervisor** (floor staff) never sees `cost_price`, `mrp`, or `selling_price` in API responses or UI (`ProductLookupModal` / `QuickTxnDrawer`).
    - **POS Cashier/Customer** sees `MRP`, `SP`, and `Discount`, never `cost_price` or `profit`.
    - **Manager & Owner** see full `CP / MRP / SP` and `Today Profit`.
- **Migration**: `supabase/migrations/005_pricing_and_margins.sql`.

---

## 7. Dedicated Cashier Role & POS Dashboard
- **User Decision**: Add a dedicated `cashier` role so store cashiers log in directly to the Store POS (`/pos`) dashboard, operate billing from there, and cannot access warehouse floor/ops/audit pages or see `cost_price` / `profit`.
- **Implementation**:
  - Added `'cashier'` to `user_role` enum and restricted `cashier` to `SALE` transactions in `process_stock_ledger()`.
  - Added `cashier: "/pos"` in `ROLE_HOME` and `ACCESS` in `middleware.ts`.
  - Redacted `cost_price` from `cashier` API responses in `materials.py` and `pos.py`.
- **Migration**: `supabase/migrations/006_cashier_role.sql`.
- Verified Cashier account: `cashier@store.com` (`Nitin`, role `cashier`, assigned to `Bhopal Central`).

---

## 8. Owner Profit Analytics & In-App Staff Management
- **Owner Analytics**: Added `GET /api/reports/analytics` and `OwnerAnalyticsPanel` showing Total Revenue, Net Profit, Margin %, Discount given, Store-wise Sales & Profit, and Top Products.
- **In-App Staff Management**: Added `GET/POST /api/auth/staff` and `StaffModal` so Owner can create Cashiers, Supervisors, Managers, and Owners directly from the app without using Supabase SQL Editor.

---

## 9. Owner Employees & Cashiers Directory
- **User Decision**: Owner dashboard should have a dedicated view to inspect and manage all employees and cashiers in one place (with each employee/cashier having their own separate login).
- **Implementation**:
  - Enhanced `GET /api/auth/staff` to include login `email` and `last_sign_in_at` from Supabase Auth, plus `PATCH /api/auth/staff/{user_id}` to reassign role or store/warehouse.
  - Organized `/owner` into clean tabs (`Overview & Profit`, `Employees & Cashiers`, `Transfers`, `Audit Log`) with `OwnerEmployeesPanel` for searching, filtering by role/site, and updating staff assignments.

---

## 10. Multi-Portal Vercel Deployment (Isolated Sessions per Role)
- **User Decision**: Deploy all portals to Vercel with **separate URLs** so logging in as Manager, Supervisor, Cashier, or Owner in different tabs never overwrites each other's session cookies on refresh.
- **Live Production URLs**:
  - Backend API: `https://knight-house-api.vercel.app`
  - Owner Portal: `https://knight-house-owner.vercel.app`
  - Manager Portal: `https://knight-house-manager.vercel.app`
  - Supervisor Portal: `https://knight-house-supervisor.vercel.app`
  - Cashier POS Portal: `https://knight-house-pos.vercel.app`

---

## 11. Customer Profiles (by Phone), GST (CGST/SGST) & Receipt Print / WhatsApp / SMS
- **User Decision**:
  - Cashier enters customer's **phone number** first; system looks up or auto-creates a **customer profile** (`customers` table) and records all future purchases (`visits_count`, `total_spent`, `customer_id`).
  - Automatic **CGST / SGST** calculation from product `gst_rate` + **Extra Charges** (e.g. carry bag).
  - **80mm Thermal / PDF Receipt Print** (`ReceiptModal.tsx`) + **Free WhatsApp (`wa.me`) & SMS (`sms:`)** bill sharing directly from the receipt modal.
- **Migration**: `supabase/migrations/007_customers_and_gst.sql`.

---

## 12. Manager Auto-Replenishment Alerts, Live Popup & Supplier Reorder
- **User Decision**: Owners don't manage every dispatch manually — **Managers** own the full warehouse-to-store replenishment workflow:
  - Automatic low-stock alerts & live popup notifications in `/manager` whenever a store drops below `min_stock_alert`.
  - Shows store remaining stock, warehouse available stock to fulfill, one-click **Dispatch**, and **Supplier Reorder Alerts** when warehouse stock also needs procurement.
  - One-click **SKU & HSN auto-generation** in `MaterialModal`.
- **Implementation**: Added `GET /api/transfers/replenishment` in `transfers.py` and `ReplenishmentPanel.tsx` in `/manager`.

---

## 13. Module B — HRMS (Attendance, Shifts & Salary Tracking)
- **User Decision**: Build Module B (HRMS) with clear visibility and strict role-based segregation:
  - **My Attendance & Shift** (All employees): Self check-in/check-out, assigned shift timing, 14-day log, own salary slips.
  - **Daily Attendance Sheet & Shifts** (Manager & Owner): Date/Role/Store filters, manual status marking (`P/H/A/L`), shift management.
  - **Salary & Payroll** (Owner only): Monthly base salary, shift assignment, attendance-based net payable calculation, and `PAID`/`PENDING` tracking.
- **Migration**: `supabase/migrations/008_hrms_attendance_shifts_salary.sql`.

---

## 14. Self-Service Owner Signup, Real-Email Validation & Employee Invite Links
- **User Decision**:
  - New business owners can self-register at `/signup` with their own real email + password + initial warehouse (`owner_id` isolation).
  - Owners can generate role-scoped **Invite Links** (`/join?token=...`) so employees/cashiers set their own real email and password.
  - **Real Email Enforcement**: `validate_real_email()` blocks disposable/fake/local domains, validates DNS/MX, and uses Supabase `sign_up` email verification so users must verify their real Google/Microsoft/Yahoo/company inbox.
- **Migration**: `supabase/migrations/009_signup_and_invites.sql`.

---

## 15. Unique Employee IDs, Shift Assignment/Delete & Shift Swap Requests
- **User Decision**:
  - Every employee gets a unique `employee_code` (`EMP-0001`, `EMP-0002`...) separate from their email.
  - Shifts tab supports **Delete Shift**, viewing **Assigned Employees** per shift, and **Assigning Shifts** to employees.
  - Daily Attendance Sheet shows both **Assigned Shift** and **Worked Shift** alongside `Emp ID`.
  - **Shift Change / Swap Requests** (for any shift: Morning, Afternoon, Evening, Night): Employees submit requests & toggle `willing_to_swap`; Manager/Supervisor can either manually pick a replacement or click **Accept (Auto-Swap)** to automatically swap with a willing employee.
- **Migration**: `supabase/migrations/010_employee_ids_and_shift_swaps.sql`.

---

## 16. Complete Multi-Tenant Isolation per Owner (`owner_id`)
- **User Decision**: Every newly registered Owner must start completely from scratch with zero data overlap from any existing Owner.
- **Implementation**: Added `owner_id` to `categories`, `materials`, `customers`, and `shifts` with per-owner unique constraints (`(owner_id, sku_code)`, `(owner_id, barcode)`, `(owner_id, name)`, `(owner_id, phone)`), and scoped all backend endpoints (`categories`, `materials`, `stock`, `transfers`, `reports`, `pos`, `hrms`) by `owner_scope_id(user)`.
- **Migration**: `supabase/migrations/011_full_multi_tenant_isolation.sql`.

---

## 17. 4-Stage Serialized Gate Inward, Supervisor Inspection, Shelf Put-Away & Encrypted Labels
- **User Decision**:
  - **Level 1 (`gate` role at `/gate`)**: Scans encrypted serialized box QR/barcode at the gate to create `IN`/`OUT`/`DAMAGE` entries (`stock_boxes`), isolated per gate employee (`gate_by = auth.uid()`). Main warehouse stock is NOT credited yet.
  - **Level 2 (`supervisor` role at `/supervisor`)**: Reviews all Level 1 gate entries, performs final inspection, and clicks **Approve & Stock IN** (which posts `IN` to `stock_ledger` & updates `current_stock`).
  - **Level 1 Shelf Put-Away (`/gate` Put-Away tab)**: Takes approved boxes (`INSPECTED_APPROVED`) to warehouse shelves and scans Box Serial + Shelf Location QR (`LOC:A-01-R1`) to update `shelf_id` (`SHELVED`). **Shelf Location Map** (`GET /api/inward/shelf-stock`) is strictly visible only to Level 2 (`supervisor`) and above.
  - **Encrypted Label & Shelf Generator (`/labels` for Manager & Owner)**: Generates batches (1–50) of unique `SN-...` serial numbers with Fernet-encrypted `KNT1:...` QR codes containing product, HSN, price, qty, sender, receiver, and destination, plus printable Shelf Location QR codes.
- **Migration**: `supabase/migrations/012_gate_inward_and_encrypted_labels.sql`.

---

## 18. Warehouse & Store Codebase Separation
- **User Decision**: Cleanly separate Warehouse and Store modules across both backend and frontend folder structures so each domain can be developed independently.
- **Structure**:
  - Backend: `app/modules/warehouse/` (`stock.py`, `inward.py`, `transfers.py`, `wms_service.py`), `app/modules/store/` (`pos.py`), `app/modules/shared/` (`auth.py`, `categories.py`, `materials.py`, `reports.py`, `hrms.py`).
  - Frontend Routes: `app/(warehouse)/` (`gate`, `supervisor`, `manager`, `labels`), `app/(store)/` (`pos`), `app/(admin)/` (`owner`, `hrms`), `app/(auth)/` (`login`, `signup`, `join`).
  - Frontend Components: `components/warehouse/`, `components/store/`, `components/shared/`, `components/layout/`, `components/ui/`.

---

## 19. Complete Physical Split: `warehouse/` vs `store/`
- **User Decision**:
  - Completely separate Warehouse (`warehouse/backend`, `warehouse/frontend`) and Store (`store/backend`, `store/frontend`) at the root directory level.
  - Remove POS from all Warehouse dashboards (Gate, Supervisor, Manager, Owner) — POS runs exclusively from its dedicated `store/` app & URL (`knight-house-pos.vercel.app` + `knight-house-store-api.vercel.app`).

---

## 20. Role-by-Role Folder Segregation (`warehouse/` & `store/`)
- **Warehouse (`warehouse/`)**: Completely independent from Store (`cashier` removed from Warehouse Staff/Invites). Segregated into role folders:
  - `app/owner/` + `components/owner/`
  - `app/manager/` + `app/labels/` + `components/manager/`
  - `app/supervisor/` + `components/supervisor/`
  - `app/gate/` + `components/gate/`
- **Store (`store/`)**: Dedicated retail store hierarchy (`owner`, `manager`, `supervisor`, `cashier`) completely independent from Warehouse:
  - `app/owner/` + `components/owner/`
  - `app/manager/` + `components/manager/`
  - `app/supervisor/` + `components/supervisor/`
  - `app/pos/` + `components/cashier/`

---

## 21. Unified KARGO Gateway & Complete Store/Warehouse Decoupling
- **User Decision**:
  - Remove all remaining `warehouse/` module dependencies from `store/backend/` (`stock.py` and `wms_service.py` moved into `store/backend/app/modules/store/`, no cross-imports or `KNT1:` warehouse token logic in Store).
  - Create a standalone `kargo/` gateway Next.js app as the single entry screen (`app > login with ID/password > directed to role domain > work there`) for both new Owner signup and existing user login.
  - Seamless cross-domain session handoff via `/auth/handoff` (`#access_token=...&refresh_token=...&next=...`) across all dedicated role portals (`knight-house-owner`, `knight-house-manager`, `knight-house-supervisor`, `knight-house-gate`, `knight-house-pos`).

---

## 22. Strictly 2 Root Folders: `kargo/` & `store/`
- **User Decision**:
  - Consolidate all Warehouse/KARGO code and database migrations under `kargo/` (`kargo/gateway/`, `kargo/backend/`, `kargo/frontend/`, `kargo/supabase/`), removing legacy root `warehouse/` and `supabase/` folders.
  - Consolidate all Store code and database migrations under `store/` (`store/backend/`, `store/frontend/`, `store/supabase/`).
