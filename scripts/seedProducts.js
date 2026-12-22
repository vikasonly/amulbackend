require('dotenv').config();
const mongoose = require('mongoose');
const Product = require('../models/Product');
const catalog = require('../config/productCatalog');

async function seedProducts() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(process.env.MONGODB_URI);
  const operations = catalog.map(product => ({
    updateOne: {
      filter: { catalogId: product.catalogId },
      update: { $setOnInsert: product },
      upsert: true
    }
  }));
  const result = await Product.bulkWrite(operations, { ordered: true });
  console.log(`Product catalog ready (${result.upsertedCount} added, existing entries preserved).`);
}

seedProducts()
  .catch(error => {
    console.error('Product catalog seed failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
