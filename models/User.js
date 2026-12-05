const mongoose = require('mongoose');

const orderHistorySchema = new mongoose.Schema({
    fullName: String,
    mobile: String,
    email: String,
    address: String,
    paymentId: String,
    courseTitle: String,
    price: String,
    status: {
        type: String,
        enum: ['Pending', 'Paid', 'Failed'], // optional but recommended
        default: 'Pending'
    },
    proofUrl: String, // Only Cloudinary image URL
    createdAt: { type: Date, default: Date.now }
});
const coursesSchema = new mongoose.Schema({
    title: String,
    details: String,
    progress: Number,
    createdAt: { type: Date, default: Date.now }
});
const certificatesSchema = new mongoose.Schema({
    title: String,
    link: String,
    createdAt: { type: Date, default: Date.now }
});

const UserSchema = new mongoose.Schema({
    subscriptionStatus: String,
    name: { type: String },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    orderHistory: [orderHistorySchema],
    courses: [coursesSchema],
    certificates: [certificatesSchema]
}, { timestamps: true });

module.exports = mongoose.model('User', UserSchema);
