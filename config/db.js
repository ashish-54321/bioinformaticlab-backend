const mongoose = require('mongoose');
require('dotenv').config();

const connectDB = async () => {
    try {
        // MONGO_DB_NAME is optional: it overrides the database in MONGO_URI
        // (handy for pointing a staging / QA server at a separate database).
        const options = process.env.MONGO_DB_NAME ? { dbName: process.env.MONGO_DB_NAME } : {};
        await mongoose.connect(process.env.MONGO_URI, options);
        console.log(`MongoDB Connected (${mongoose.connection.name})`);
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
};

module.exports = connectDB;
