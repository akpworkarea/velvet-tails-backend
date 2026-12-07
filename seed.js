// Dev/load-test seed. Usage: npm run seed
// Creates a test customer, a GST tax config and 10 sample products under Cats > Cat Accessories.
// WARNING: deletes existing *@test.com users, all TaxConfig docs and the sample products it created before.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from './models/User.js';
import Product from './models/Product.js';
import TaxConfig from './models/TaxConfig.js';
import PetType from './models/PetType.js';
import Category from './models/Category.js';

dotenv.config();

const seedDatabase = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB for seeding...');

    // Clean previous seed data
    await User.deleteMany({ email: /@test\.com$/ });
    await Product.deleteMany({ legacyCategory: 'seed' });
    await TaxConfig.deleteMany({});

    // 1. Tax Config
    await TaxConfig.create({ name: 'GST 18%', rate: 18, inclusive: false, isActive: true });

    // 2. Catalog: Cats > Cat Accessories (created only if missing)
    const cats = (await PetType.findOne({ slug: 'cats' })) || (await PetType.create({ name: 'Cats', slug: 'cats', sortOrder: 2 }));
    const accessories =
      (await Category.findOne({ petType: cats._id, slug: 'cat-accessories' })) ||
      (await Category.create({ petType: cats._id, name: 'Cat Accessories', group: 'accessories' }));

    // 3. Customer
    const user = await User.create({
      name: 'Test Customer',
      email: 'customer@test.com',
      passwordHash: 'Password123!',
      role: 'user'
    });

    // 4. Products
    const productsData = Array.from({ length: 10 }).map((_, i) => ({
      title: `Leather Collar Premium ${i + 1}`,
      description: `Durable handcrafted pet accessory item #${i + 1} with high comfort rating.`,
      price: (299 + i * 100) * 100, // paise (₹299 to ₹1199)
      petType: cats._id,
      category: accessories._id,
      legacyCategory: 'seed',
      inventory: 500,
      images: [{ url: `https://via.placeholder.com/150?text=Item+${i + 1}`, publicId: `img_${i + 1}` }],
      dimensions: { length: 12, breadth: 8, height: 2, weight: 0.3 }
    }));
    const products = await Product.create(productsData);

    console.log('\n✅ Seeding complete');
    console.log(`- Created ${products.length} catalog items`);
    console.log(`- Test user ID:      ${user._id}  (customer@test.com / Password123!)`);
    console.log(`- Sample product ID: ${products[0]._id}`);
    process.exit(0);
  } catch (err) {
    console.error('❌ Seeding failed:', err);
    process.exit(1);
  }
};

seedDatabase();
