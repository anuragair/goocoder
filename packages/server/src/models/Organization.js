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
      .replace(/(^-|-$)/g, '');
  }
  next();
});

const Organization = mongoose.model('Organization', organizationSchema);
export default Organization;
