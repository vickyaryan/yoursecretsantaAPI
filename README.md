# YourSecretSanta Backend API (Standalone)

Independent **NestJS 12 + Prisma 6 + MongoDB Atlas** REST API for YourSecretSanta.

## Endpoints
- Health: `/api/v1/health` & `/api/v1/health/ready`
- Swagger Docs: `/api/docs`
- Auth: `/api/v1/auth/*` (Register, Login, Refresh Rotation, Forgot/Reset Password)
- Products & Persistent DB Images: `/api/v1/products`, `/api/v1/products/images/:imageId`
- Checkout & Payments: `/api/v1/checkout/*`, `/api/v1/payments/*`
- Customer & Admin Dashboards: `/api/v1/customer/*`, `/api/v1/admin/*`

## Git / Hostinger / Node.js Deployment
1. Push this folder to your GitHub repository.
2. Set **Node.js 22.x**, **Package manager: `npm`**, **Entry file: `dist/main.js`** (or Start command: `npm start`).
3. Configure Environment Variables (see `.env.example`).
4. `npm install` automatically runs `prisma generate && nest build` via `postinstall`.
