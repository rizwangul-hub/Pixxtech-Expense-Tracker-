import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

/**
 * User Schema
 * Manages system authentication credentials and Role-Based Access Control (RBAC).
 */
const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'User name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/,
        'Please enter a valid email address',
      ],
      index: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters long'],
      select: false, // Hidden by default from queries
    },
    role: {
      type: String,
      enum: {
        values: ['ADMIN', 'DATA_ENTRY', 'ADMIN_PUBLISHER', 'VERIFIER', 'VERIFICATION_MANAGER', 'ATTENDANCE_TAKER'],
        message: 'Role must be ADMIN, DATA_ENTRY, ADMIN_PUBLISHER, VERIFIER, VERIFICATION_MANAGER, or ATTENDANCE_TAKER',
      },
      default: 'DATA_ENTRY',
      required: true,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    lastLogoutAt: {
      type: Date,
      default: null,
    },
    lastActiveAt: {
      type: Date,
      default: null,
    },
    loginCount: {
      type: Number,
      default: 0,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deletedByName: {
      type: String,
      default: null,
    },
    attendanceReminder: {
      enabled: { type: Boolean, default: true },
      soundEnabled: { type: Boolean, default: true },
      onlyWhenUnmarked: { type: Boolean, default: false },
      schedules: [
        {
          _id: false,
          id: { type: String, required: true, trim: true },
          time: { type: String, required: true, trim: true },
          office: { type: String, enum: ['ALL', 'AMIN_PARK', 'BAHRIA'], default: 'ALL' },
          label: { type: String, trim: true, default: '' },
          enabled: { type: Boolean, default: true },
        },
      ],
      updatedAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving if modified
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare entered password with stored hashed password
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// Check if user has administrative privileges
userSchema.methods.isAdmin = function () {
  return this.role === 'ADMIN' || this.role === 'ADMIN_PUBLISHER';
};

// Check if user has verification privileges (Khurshid Anwar)
userSchema.methods.isVerifier = function () {
  return this.role === 'VERIFIER' || this.role === 'VERIFICATION_MANAGER';
};

export const User = mongoose.model('User', userSchema);
export default User;
