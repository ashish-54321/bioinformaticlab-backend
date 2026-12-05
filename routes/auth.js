const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const upload = require("../utils/cloudinaryStorage");
require('dotenv').config();
const mongoose = require('mongoose');
const router = express.Router();
const price = require('../utils/pricedata'); // adjust the path as needed


// Root Endpoint
router.get('/', (req, res) => {
    res.status(200).send('Ashish API is Live');
});

// Signup route
router.post('/signup', async (req, res) => {
    const { name, email, password } = req.body;
    try {
        // Check Point 
        if (!name || !email || !password) {
            return res.status(400).json({ message: 'Check All Fields Required' });

        }

        const existingUser = await User.findOne({ email });
        if (existingUser) return res.status(400).json({ message: 'User already exists' });


        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = new User({ name, email, password: hashedPassword });
        await newUser.save();

        res.status(200).json({
            message: 'Your account has been created successfully. You can now log in and start exploring.', user: {
                id: newUser._id,
                name: newUser.name,
                email: newUser.email
                // Do NOT include password
            }
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Login route
router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const user = await User.findOne({ email });
        if (!user) return res.status(400).json({ message: 'Incorrect email . Please try again' });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ message: 'Incorrect password. Please try again or reset your password.' });

        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1d' });
        res.status(200).json({ token, message: 'Welcome back! You have logged in successfully. Redirecting to your dashboard...', user: { id: user._id, name: user.name, email: user.email } });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Payement Proof Database

router.post("/payment-proof", upload.single("proof"), async (req, res) => {
    let { userId, fullName, mobile, email, address, paymentId, courseName, price, plan } = req.body;

    // Fallback: if userId is missing or invalid, assign a dummy string (you may want to reject instead)
    if (!userId || typeof userId !== "string" || !mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ error: "Invalid or missing userId." });
    }

    if (!fullName || !mobile || !email || !address || !paymentId || !courseName || !price || !plan) {
        return res.status(400).json({ error: "All fields are required." });
    }

    if (!req.file || !req.file.path) {
        return res.status(400).json({ error: "Proof image is required." });
    }

    const proofUrl = req.file.path;

    try {
        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: "User not found!" });
        }

        user.orderHistory.push({
            fullName,
            mobile,
            email,
            address,
            paymentId,
            proofUrl,
            courseName,
            price,
            submittedAt: new Date()
        });

        await user.save();
        res.json({ message: "Payment proof submitted successfully", url: proofUrl });
    } catch (err) {
        console.error("Error submitting payment proof:", err);
        res.status(500).json({ error: "Internal server error" });
    }
});


// Dashboard endpoint
router.post('/dashboard', async (req, res) => {
    const { _id } = req.body;

    if (!_id) {
        return res.status(400).json({ error: 'User ID (_id) is required' });
    }

    try {
        const user = await User.findById(_id).lean();

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const response = {
            user: {
                name: user.name,
                email: user.email,
                subscriptionStatus: user.subscriptionStatus || 'Not Active',
                avatar: 'https://cdn-icons-png.flaticon.com/512/3135/3135715.png',
                phone: user.mobile || 'N/A',
            },
            courses: user.courses || [],
            orders: user.orderHistory || [],
            certificates: user.certificates || [],
        };

        return res.status(200).json(response);

    } catch (err) {
        console.error('Dashboard fetch error:', err);
        return res.status(500).json({ error: 'Server error' });
    }
});


// Get Course Price

router.post('/get-price', (req, res) => {
    const { courseId } = req.body;
    try {
        if (!courseId) {
            return res.status(400).json({ error: 'Course ID is required' });
        }

        const courseData = price.find(item => item.courseId === courseId);

        if (!courseData) {
            return res.status(404).json({ error: 'Course not found' });
        }

        return res.status(200).json(courseData);
    } catch {
        return res.status(404).json({ error: 'Internal Server Error' });
    }
});




module.exports = router;
