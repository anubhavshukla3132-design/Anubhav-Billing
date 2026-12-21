const mongoose = require('mongoose');

const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI;
    if (!mongoUri) {
      console.warn('⚠️ MONGO_URI is not set. Running without database connection.');
      return null;
    }

    const conn = await mongoose.connect(mongoUri);
    console.log(`MongoDB Connected: ${conn.connection.host}`);

    // Migrate legacy single-field unique index on medicines.name -> compound { name, batchNo }
    try {
      const medCollection = conn.connection.collection('medicines');
      const indexes = await medCollection.indexes();
      const legacyNameIdx = indexes.find(
        (idx) => idx.unique && idx.key && idx.key.name === 1 && Object.keys(idx.key).length === 1
      );
      if (legacyNameIdx) {
        await medCollection.dropIndex(legacyNameIdx.name);
        console.log('Dropped legacy unique index on medicines.name for multi-batch support.');
      }
    } catch (idxErr) {
      // Collection may not exist yet on fresh DB; ignore NamespaceNotFound
      if (idxErr.codeName !== 'NamespaceNotFound') {
        console.warn('Index check note:', idxErr.message);
      }
    }

    return conn;
  } catch (error) {
    console.error(`MongoDB Connection Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
