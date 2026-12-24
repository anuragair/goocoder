import mongoose from 'mongoose';

const organizationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Organization name is required'],
      trim: true,
      maxlength: 100,
    },
    slug: {
      type: String,
      unique: true,
      lowercase: true,
      trim: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    accessInitialized: Boolean,
    members: [{
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      role: { type: String, enum: ['admin', 'member', 'viewer'], required: true },
      repositories: [mongoose.Schema.Types.ObjectId],
    }],
    invites: [{
      email: String,
      digest: String,
      role: { type: String, enum: ['admin', 'member', 'viewer'] },
      expiresAt: Date,
    }],
    activity: [{
      actor: mongoose.Schema.Types.ObjectId,
      action: String,
      target: String,
      at: Date,
    }],
    plan: {
      type: String,
      enum: ['startup', 'growth', 'enterprise'],
      default: 'startup',
    },
    settings: {
      maxRepos: { type: Number, default: 5 },
      maxMembers: { type: Number, default: 3 },
      maxQueriesPerDay: { type: Number, default: 100 },
    },
    githubToken: {
      type: String,
      default: null,
      select: false, // Never expose token in queries
    },
  },
  {
    timestamps: true,
  }
);

// Auto-generate slug from name
organizationSchema.pre('save', function (next) {
  if (this.isModified('name')) {
    this.slug = this.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') + '-' + this._id;
  }
  next();
});

organizationSchema.index({ 'members.userId': 1 });
organizationSchema.index({ ownerId: 1 });

const Organization = mongoose.model('Organization', organizationSchema);
export default Organization;
