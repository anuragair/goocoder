import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Organization from '../models/Organization.js';
import env from '../config/env.js';

class AuthService {
  /**
   * Register a new user + auto-create their organization
   */
  static async register({ name, email, password, orgName }) {
    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      const error = new Error('User with this email already exists.');
      error.statusCode = 409;
      throw error;
    }

    // Create user
    const user = await User.create({
      name,
      email,
      password,
      role: 'admin', // First user is org admin
    });

    // Create organization with user as owner
    const org = await Organization.create({
      name: orgName || `${name}'s Team`,
      ownerId: user._id,
    });

    // Link user to organization
    user.organizationId = org._id;
    await user.save();

    // Generate token
    const token = this.generateToken(user._id);

    return {
      user: user.toJSON(),
      organization: org,
      token,
    };
  }

  /**
   * Login with email + password
   */
  static async login({ email, password }) {
    // Find user with password field included
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      const error = new Error('Invalid email or password.');
      error.statusCode = 401;
      throw error;
    }

    // Compare password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      const error = new Error('Invalid email or password.');
      error.statusCode = 401;
      throw error;
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    // Generate token
    const token = this.generateToken(user._id);

    return {
      user: user.toJSON(),
      token,
    };
  }

  /**
   * Get current user profile
   */
  static async getProfile(userId) {
    const user = await User.findById(userId).populate('organizationId');
    if (!user) {
      const error = new Error('User not found.');
      error.statusCode = 404;
      throw error;
    }
    return user;
  }

  /**
   * Generate JWT token
   */
  static generateToken(userId) {
    return jwt.sign({ userId }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN,
    });
  }
}

export default AuthService;
