import { useState } from 'react';
import Header from '../components/layout/Header.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Badge from '../components/ui/Badge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  User,
  Building,
  Key,
  CreditCard,
  Shield,
  Save,
  Check,
  Crown,
  Zap,
  Infinity,
} from 'lucide-react';

const plans = [
  {
    name: 'Startup',
    price: 'Free',
    features: ['5 repositories', '100 queries/day', '3 team members', 'Community support'],
    color: 'brand',
    current: true,
  },
  {
    name: 'Growth',
    price: '$49/mo',
    features: ['25 repositories', '1,000 queries/day', '15 team members', 'Priority support'],
    color: 'accent',
    current: false,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    features: ['Unlimited repos', 'Unlimited queries', 'Unlimited members', 'Dedicated support'],
    color: 'brand',
    current: false,
    icon: Crown,
  },
];

export default function SettingsPage() {
  const { user } = useAuth();
  const [saved, setSaved] = useState(false);
  const [settings, setSettings] = useState({
    name: user?.name || '',
    email: user?.email || '',
    orgName: user?.organizationId?.name || '',
    githubToken: '',
  });

  const handleSave = async () => {
    // TODO: API call to update settings
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="min-h-screen">
      <Header title="Settings" subtitle="Manage your account and organization" />

      <div className="p-8 max-w-4xl">
        {/* Profile section */}
        <section className="glass-card p-6 mb-6">
          <div className="flex items-center gap-3 mb-5">
            <User className="w-5 h-5 text-brand-400" />
            <h2 className="text-base font-semibold text-white">Profile</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              id="settings-name"
              label="Full name"
              value={settings.name}
              onChange={(e) => setSettings({ ...settings, name: e.target.value })}
              icon={User}
            />
            <Input
              id="settings-email"
              label="Email"
              value={settings.email}
              onChange={(e) => setSettings({ ...settings, email: e.target.value })}
              disabled
            />
          </div>
        </section>

        {/* Organization section */}
        <section className="glass-card p-6 mb-6">
          <div className="flex items-center gap-3 mb-5">
            <Building className="w-5 h-5 text-brand-400" />
            <h2 className="text-base font-semibold text-white">Organization</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              id="settings-org"
              label="Organization name"
              value={settings.orgName}
              onChange={(e) => setSettings({ ...settings, orgName: e.target.value })}
              icon={Building}
            />
            <Input
              id="settings-token"
              label="GitHub Personal Access Token"
              type="password"
              placeholder="ghp_xxxxxxxxxxxx"
              value={settings.githubToken}
              onChange={(e) => setSettings({ ...settings, githubToken: e.target.value })}
              icon={Key}
            />
          </div>
          <p className="text-xs text-slate-500 mt-2">
            This token is used to access private repositories. Stored encrypted.
          </p>
        </section>

        {/* Save button */}
        <div className="flex justify-end mb-10">
          <Button
            icon={saved ? Check : Save}
            variant={saved ? 'accent' : 'primary'}
            onClick={handleSave}
          >
            {saved ? 'Saved!' : 'Save changes'}
          </Button>
        </div>

        {/* Billing / Plans */}
        <section>
          <div className="flex items-center gap-3 mb-5">
            <CreditCard className="w-5 h-5 text-brand-400" />
            <h2 className="text-base font-semibold text-white">Plan & Billing</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {plans.map((plan, i) => (
              <div
                key={i}
                className={`
                  glass-card p-5 relative
                  ${plan.current ? 'border-brand-500/30 glow-brand' : ''}
                `}
              >
                {plan.current && (
                  <Badge color="brand" className="absolute top-4 right-4">
                    Current
                  </Badge>
                )}

                <div className="flex items-center gap-2 mb-3">
                  {plan.icon ? (
                    <plan.icon className="w-5 h-5 text-amber-400" />
                  ) : (
                    <Shield className="w-5 h-5 text-brand-400" />
                  )}
                  <h3 className="text-lg font-bold text-white">{plan.name}</h3>
                </div>

                <p className="text-2xl font-bold text-white mb-4">
                  {plan.price}
                  {plan.price !== 'Free' && plan.price !== 'Custom' && (
                    <span className="text-sm text-slate-500 font-normal"> /month</span>
                  )}
                </p>

                <ul className="space-y-2 mb-5">
                  {plan.features.map((feat, j) => (
                    <li key={j} className="flex items-center gap-2 text-sm text-slate-300">
                      <Check className="w-3.5 h-3.5 text-brand-400 shrink-0" />
                      {feat}
                    </li>
                  ))}
                </ul>

                <Button
                  variant={plan.current ? 'secondary' : 'primary'}
                  size="sm"
                  className="w-full"
                  disabled={plan.current}
                >
                  {plan.current ? 'Current plan' : plan.price === 'Custom' ? 'Contact sales' : 'Upgrade'}
                </Button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
