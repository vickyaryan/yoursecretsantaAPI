# YourSecretSantaAPI — Architecture, ER Diagram & Operations Guide

## 1. Database ER Diagram

```mermaid
erDiagram
  Role ||--o{ User : assigns
  Role ||--o{ RolePermission : grants
  Permission ||--o{ RolePermission : mapped
  User ||--o{ UserRole : has
  User ||--o{ RefreshToken : owns
  User ||--o{ UserAddress : has
  User ||--o| Cart : owns
  User ||--o| Wishlist : owns
  User ||--o{ Order : places
  User ||--o{ SupportTicket : opens
  User ||--o{ Notification : receives
  Product ||--|| Inventory : tracks
  Inventory ||--o{ InventoryTransaction : logs
  Order ||--o{ OrderItem : snapshots
  Order ||--o{ Payment : records
  Order ||--o{ Refund : tracks
  Order ||--o| Shipment : ships
```

## 2. Granular RBAC Matrix

| Role | Permissions |
| --- | --- |
| `SUPER_ADMIN` | All 16 permissions including `staff.manage` |
| `ADMIN` | All operational permissions except `staff.manage` |
| `PRODUCT_MANAGER` | `products.*`, `inventory.*` |
| `ORDER_MANAGER` | `orders.read`, `orders.update`, `orders.cancel`, `customers.read` |
| `CUSTOMER` | Own `/customer/*`, `/cart/*`, `/wishlist/*`, `/checkout/*` |

## 3. Backup & Restore

- **Backup**: Run `docker/backup.sh` via cron daily (`0 2 * * *`).
- **Restore**:
  ```bash
  pg_restore --clean --if-exists -d "$DATABASE_URL" /var/backups/yoursecretsanta/yss_db_YYYYMMDD_HHMMSS.dump
  ```
