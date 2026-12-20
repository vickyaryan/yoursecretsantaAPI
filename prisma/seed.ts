import { PrismaClient, RoleName, DiscountType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding YourSecretSantaAPI PostgreSQL database...');

  // 1. Seed Roles
  const roleNames: RoleName[] = [
    'SUPER_ADMIN',
    'ADMIN',
    'PRODUCT_MANAGER',
    'ORDER_MANAGER',
    'CUSTOMER',
  ];
  const roleMap: Record<string, string> = {};
  for (const name of roleNames) {
    const role = await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name, description: `${name} role` },
    });
    roleMap[name] = role.id;
  }

  // 2. Seed Granular Permissions & RolePermission Mappings
  const permCodes = [
    'products.read',
    'products.create',
    'products.update',
    'products.delete',
    'orders.read',
    'orders.update',
    'orders.cancel',
    'orders.refund',
    'inventory.read',
    'inventory.update',
    'customers.read',
    'customers.update',
    'analytics.read',
    'staff.manage',
    'settings.manage',
    'audit_logs.read',
  ];
  const permMap: Record<string, string> = {};
  for (const code of permCodes) {
    const p = await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, description: code },
    });
    permMap[code] = p.id;
  }

  const rolePermMatrix: Record<string, string[]> = {
    SUPER_ADMIN: permCodes,
    ADMIN: permCodes.filter((p) => p !== 'staff.manage'),
    PRODUCT_MANAGER: [
      'products.read',
      'products.create',
      'products.update',
      'products.delete',
      'inventory.read',
      'inventory.update',
    ],
    ORDER_MANAGER: [
      'orders.read',
      'orders.update',
      'orders.cancel',
      'customers.read',
    ],
  };

  for (const [roleName, perms] of Object.entries(rolePermMatrix)) {
    const rId = roleMap[roleName];
    for (const pCode of perms) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: rId, permissionId: permMap[pCode] } },
        update: {},
        create: { roleId: rId, permissionId: permMap[pCode] },
      });
    }
  }

  // 3. Seed Super Admin User
  const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@yoursecretsanta.in';
  const adminPass = process.env.SEED_ADMIN_PASSWORD || 'ChangeMeImmediately!2026';
  const passwordHash = await bcrypt.hash(adminPass, 12);

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: 'Super Admin',
      email: adminEmail,
      passwordHash,
      isEmailVerified: true,
      roleId: roleMap['SUPER_ADMIN'],
    },
  });

  // 4. Seed Categories
  const categoriesData = [
    { name: 'Romantic Gifts', slug: 'romantic-gifts', sortOrder: 1 },
    { name: 'Birthday Gifts', slug: 'birthday-gifts', sortOrder: 2 },
    { name: 'Cute Plush & Toys', slug: 'cute-plush-toys', sortOrder: 3 },
    { name: 'Desk & Home Decor', slug: 'desk-home-decor', sortOrder: 4 },
    { name: 'Drinkware & Lifestyle', slug: 'drinkware-lifestyle', sortOrder: 5 },
    { name: 'Jewelry & Keepsakes', slug: 'jewelry-keepsakes', sortOrder: 6 },
  ];
  const catMap: Record<string, string> = {};
  for (const c of categoriesData) {
    const rec = await prisma.category.upsert({
      where: { slug: c.slug },
      update: {},
      create: c,
    });
    catMap[c.slug] = rec.id;
  }

  // 5. Seed Required Collections
  const collectionsData = [
    { name: 'All Products', slug: 'all-products', sortOrder: 1 },
    { name: 'Romantic Gifts', slug: 'romantic-gifts', ruleTag: 'romantic', sortOrder: 2 },
    { name: 'Gifts for Him', slug: 'gifts-for-him', ruleTag: 'for-him', sortOrder: 3 },
    { name: 'Gifts for Her', slug: 'gifts-for-her', ruleTag: 'for-her', sortOrder: 4 },
    { name: 'Birthday Gifts', slug: 'birthday-gifts', ruleTag: 'birthday', sortOrder: 5 },
    { name: 'Anniversary Gifts', slug: 'anniversary-gifts', ruleTag: 'romantic', sortOrder: 6 },
    { name: 'Gifts Under ₹499', slug: 'gifts-under-499', ruleMaxPrice: 499, sortOrder: 7 },
    { name: 'Gifts Under ₹999', slug: 'gifts-under-999', ruleMaxPrice: 999, sortOrder: 8 },
  ];
  for (const col of collectionsData) {
    await prisma.collection.upsert({
      where: { slug: col.slug },
      update: {},
      create: col,
    });
  }

  // 6. Seed 13 Reference Products
  const products = [
    { name: 'Aesthetic Alarm Clock', slug: 'aesthetic-alarm-clock', sku: 'YSS-AAC-001', price: 449, compareAtPrice: 699, stock: 25, cat: 'desk-home-decor', tags: ['for-him', 'for-her', 'birthday'] },
    { name: 'Coffee Mug', slug: 'coffee-mug', sku: 'YSS-CMG-002', price: 349, compareAtPrice: 499, stock: 40, cat: 'drinkware-lifestyle', tags: ['for-him', 'for-her', 'birthday'] },
    { name: 'Cute Glowing Panda', slug: 'cute-glowing-panda', sku: 'YSS-CGP-003', price: 699, compareAtPrice: 999, stock: 30, cat: 'desk-home-decor', tags: ['for-her', 'birthday', 'cute'] },
    { name: 'Golden Rose', slug: 'golden-rose', sku: 'YSS-GLR-004', price: 499, compareAtPrice: 799, stock: 35, cat: 'romantic-gifts', tags: ['for-her', 'romantic', 'birthday'] },
    { name: 'Handicraft Love Cottage', slug: 'handicraft-love-cottage', sku: 'YSS-HLC-005', price: 899, compareAtPrice: 1299, stock: 15, cat: 'romantic-gifts', tags: ['for-her', 'romantic'] },
    { name: 'Love Pearl Pendant', slug: 'love-pearl-pendant', sku: 'YSS-LPP-006', price: 799, compareAtPrice: 1199, stock: 20, cat: 'jewelry-keepsakes', tags: ['for-her', 'romantic', 'birthday'] },
    { name: 'Silver Promise Couple', slug: 'silver-promise-couple', sku: 'YSS-SPC-007', price: 949, compareAtPrice: 1499, stock: 18, cat: 'jewelry-keepsakes', tags: ['for-him', 'for-her', 'romantic'] },
    { name: 'Sleepy Furry Pet - Talking Cat', slug: 'sleepy-furry-pet-talking-cat', sku: 'YSS-SFC-008', price: 599, compareAtPrice: 899, stock: 22, cat: 'cute-plush-toys', tags: ['for-her', 'birthday', 'cute'] },
    { name: 'Sleepy Furry Pet - Talking Dog', slug: 'sleepy-furry-pet-talking-dog', sku: 'YSS-SFD-009', price: 599, compareAtPrice: 899, stock: 22, cat: 'cute-plush-toys', tags: ['for-him', 'for-her', 'birthday', 'cute'] },
    { name: 'Soft Mist Tumbler', slug: 'soft-mist-tumbler', sku: 'YSS-SMT-010', price: 649, compareAtPrice: 949, stock: 28, cat: 'drinkware-lifestyle', tags: ['for-him', 'for-her', 'birthday'] },
    { name: 'Spinning Love Orbit', slug: 'spinning-love-orbit', sku: 'YSS-SLO-011', price: 1199, compareAtPrice: 1699, stock: 14, cat: 'desk-home-decor', tags: ['for-him', 'romantic', 'birthday'] },
    { name: 'Sweetheart Teddy Bear', slug: 'sweetheart-teddy-bear', sku: 'YSS-STB-012', price: 479, compareAtPrice: 699, stock: 32, cat: 'cute-plush-toys', tags: ['for-her', 'romantic', 'birthday', 'cute'] },
    { name: 'Twirling Rose Lamp', slug: 'twirling-rose-lamp', sku: 'YSS-TRL-013', price: 1299, compareAtPrice: 1799, stock: 16, cat: 'romantic-gifts', tags: ['for-her', 'romantic', 'birthday'] },
  ];

  for (const p of products) {
    const existing = await prisma.product.findUnique({ where: { slug: p.slug } });
    if (!existing) {
      await prisma.product.create({
        data: {
          name: p.name,
          slug: p.slug,
          sku: p.sku,
          description: `${p.name} — curated luxury gift item from YourSecretSanta.`,
          price: p.price,
          compareAtPrice: p.compareAtPrice,
          tags: p.tags,
          status: 'ACTIVE',
          isFeatured: true,
          isBestseller: p.price <= 799,
          categories: {
            create: [{ categoryId: catMap[p.cat] }],
          },
          inventory: {
            create: {
              sku: p.sku,
              quantityAvailable: p.stock,
              transactions: {
                create: {
                  type: 'RESTOCK',
                  quantity: p.stock,
                  note: 'Initial seed stock',
                },
              },
            },
          },
        },
      });
    }
  }

  // 7. Seed Default Coupon & Settings
  await prisma.coupon.upsert({
    where: { code: 'SANTA10' },
    update: {},
    create: {
      code: 'SANTA10',
      description: '10% off on orders above ₹499 (up to ₹250)',
      discountType: DiscountType.PERCENTAGE,
      discountValue: 10,
      minOrderValue: 499,
      maxDiscount: 250,
      isActive: true,
    },
  });

  await prisma.siteSetting.upsert({
    where: { key: 'cod_enabled' },
    update: {},
    create: { key: 'cod_enabled', value: 'true' },
  });

  console.log('YourSecretSantaAPI seed completed!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
