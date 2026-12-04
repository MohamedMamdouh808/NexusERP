require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
(async () => {
  const cols = await prisma.$queryRawUnsafe(`
    SELECT column_name, data_type FROM information_schema.columns
    WHERE table_name = 'login_attempts' ORDER BY ordinal_position
  `);
  console.log('COLUMNS:', JSON.stringify(cols, null, 2));
  await prisma.$disconnect();
})();
