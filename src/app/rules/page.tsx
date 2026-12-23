"use client";

import { useState } from "react";
import { useData } from "@/hooks/useData";
import { v4 as uuid } from "uuid";
import { hasOldDefaultRules } from "@/lib/scoring";
import type { Rule, RuleField, RuleOperator } from "@/lib/types";
import { SlidersHorizontal, RotateCcw, Plus, X, AlertCircle } from "lucide-react";

const FIELD_OPTIONS: { value: RuleField; label: string }[] = [
  { value: "followers_count", label: "Followers" },
  { value: "following_count", label: "Following" },
  { value: "posts_count", label: "Posts" },
  { value: "has_profile_pic", label: "Has Profile Picture" },
  { value: "is_default_profile_pic", label: "Default Instagram Avatar" },
  { value: "is_private", label: "Private Account" },
  { value: "is_verified", label: "Verified Account" },
  { value: "is_business", label: "Business Account" },
  { value: "username", label: "Username" },
  { value: "full_name", label: "Full Name" },
  { value: "biography", label: "Biography" },
  { value: "account_age_days", label: "Account Age (days)" },
  { value: "followers_following_ratio", label: "Followers / Following Ratio" },
  { value: "username_digit_count", label: "Digits in Username" },
  { value: "is_all_digits_username", label: "All-Digits Username" },
  { value: "is_username_gibberish", label: "Gibberish Username (No Vowels)" },
  { value: "trailing_digit_count", label: "Trailing Digits in Username" },
  { value: "is_bio_empty", label: "Empty Bio" },
  { value: "is_full_name_empty", label: "Empty Full Name" },
  { value: "is_followers_zero", label: "Zero Followers" },
  { value: "is_following_zero", label: "Zero Following" },
];

const OPERATOR_OPTIONS: { value: RuleOperator; label: string; type: "num" | "str" | "bool" }[] = [
  { value: "gt", label: "Greater than (>)", type: "num" },
  { value: "lt", label: "Less than (<)", type: "num" },
  { value: "eq", label: "Equals (=)", type: "num" },
  { value: "neq", label: "Not equals (≠)", type: "num" },
  { value: "contains", label: "Contains", type: "str" },
  { value: "not_contains", label: "Does not contain", type: "str" },
  { value: "is_true", label: "Is true", type: "bool" },
  { value: "is_false", label: "Is false", type: "bool" },
];

const NUMERIC_FIELDS = new Set<RuleField>([
  "followers_count", "following_count", "posts_count",
  "account_age_days", "followers_following_ratio", "username_digit_count",
  "trailing_digit_count",
]);
const BOOL_FIELDS = new Set<RuleField>([
  "has_profile_pic", "is_private", "is_verified", "is_business",
  "is_default_profile_pic", "is_all_digits_username", "is_username_gibberish",
  "is_bio_empty", "is_full_name_empty", "is_followers_zero", "is_following_zero",
]);

function getOpsForField(field: RuleField): RuleOperator[] {
  if (NUMERIC_FIELDS.has(field)) return ["gt", "lt", "eq", "neq"];
  if (BOOL_FIELDS.has(field)) return ["is_true", "is_false"];
  return ["contains", "not_contains"];
}

export default function RulesPage() {
  const { rules, saveRules, resetRules } = useData();
  const [showEditor, setShowEditor] = useState(false);

  const handleToggle = (id: string) => {
    const updated = rules.map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r
    );
    saveRules(updated);
  };

  const handlePoints = (id: string, points: number) => {
    const updated = rules.map((r) =>
      r.id === id ? { ...r, points: Math.max(1, Math.min(100, points)) } : r
    );
    saveRules(updated);
  };

  const handleDelete = (id: string) => {
    const updated = rules.filter((r) => r.id !== id);
    saveRules(updated);
  };

  const outdated = hasOldDefaultRules(rules);
  const activeCount = rules.filter((r) => r.enabled).length;

  return (
    <div className="space-y-6">
      {outdated && (
        <div className="card p-4 flex items-center gap-3 flex-wrap text-sm">
          <span className="text-[#eab308] flex-1 min-w-60">You still have the old rules, which count the same thing twice and mark private accounts as suspicious. The new defaults are fairer.</span>
          <button className="btn btn-primary text-sm" onClick={resetRules}>Use the new rules</button>
        </div>
      )}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Scoring rules</h1>
          <p className="text-sm text-[#a1a1aa] mt-0.5">
            {activeCount} of {rules.length} rules active
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-ghost text-sm" onClick={resetRules}>
            <RotateCcw size={14} /> Reset Defaults
          </button>
          <button className="btn btn-primary text-sm" onClick={() => setShowEditor(!showEditor)}>
            <Plus size={14} /> {showEditor ? "Cancel" : "New Rule"}
          </button>
        </div>
      </div>

      {/* New Rule Editor */}
      {showEditor && (
        <NewRuleForm onSave={() => setShowEditor(false)} />
      )}

      {/* Info card */}
      <div className="card p-4">
        <p className="text-sm text-[#a1a1aa] leading-relaxed">
          Each rule that matches adds points, up to 100. <strong className="text-white">30+</strong> counts as suspicious, <strong className="text-white">60+</strong> as very suspicious. Unknown details never add points, so rules about posts, followers and bios only count after a scan.
        </p>
      </div>

      {/* Rules list */}
      {rules.length === 0 ? (
        <div className="card p-12 text-center">
          <SlidersHorizontal size={36} className="mx-auto mb-3 text-[#27272a]" />
          <p className="text-sm text-[#8b8b94]">No rules defined.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {rules.map((rule) => {
            const opLabel = OPERATOR_OPTIONS.find((o) => o.value === rule.operator)?.label || rule.operator;
            const fieldLabel = FIELD_OPTIONS.find((f) => f.value === rule.field)?.label || rule.field;
            return (
              <div key={rule.id} className="card p-4 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-3">
                {/* Toggle */}
                <button
                  className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                    rule.enabled ? "bg-[#6366f1]" : "bg-[#27272a]"
                  }`}
                  onClick={() => handleToggle(rule.id)}
                  role="switch"
                  aria-checked={rule.enabled}
                  aria-label={rule.name}
                >
                  <div
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                      rule.enabled ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>

                {/* Info: on phones it fills the first line, with the slider below */}
                <div className="flex-1 basis-[calc(100%-4rem)] sm:basis-0 min-w-0">
                  <div className="text-sm font-medium text-white">{rule.name}</div>
                  <div className="text-xs text-[#8b8b94] mt-0.5 font-mono">
                    {fieldLabel} {opLabel} {rule.value}
                    {!rule.enabled && <span className="ml-2 text-[#8b8b94] italic">(disabled)</span>}
                  </div>
                </div>

                {/* Points slider */}
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-[#8b8b94] font-mono">Pts</span>
                  <input
                    type="range"
                    min={1}
                    max={50}
                    value={rule.points}
                    onChange={(e) => handlePoints(rule.id, parseInt(e.target.value))}
                    className="w-20 accent-[#6366f1]"
                  />
                  <span className="text-sm font-mono font-semibold text-white/70 w-6 text-right">
                    {rule.points}
                  </span>
                </div>

                {/* Badge */}
                <div className="w-2 h-2 rounded-full shrink-0" style={{ background: rule.color || "#6366f1" }} />

                {/* Delete */}
                <button className="btn btn-ghost btn-icon" onClick={() => handleDelete(rule.id)} title="Delete" aria-label={`Delete ${rule.name}`}>
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NewRuleForm({ onSave }: { onSave: () => void }) {
  const { rules, saveRules } = useData();
  const [name, setName] = useState("");
  const [field, setField] = useState<RuleField>("followers_count");
  const [operator, setOperator] = useState<RuleOperator>("gt");
  const [value, setValue] = useState("");
  const [points, setPoints] = useState(15);
  const [error, setError] = useState("");

  const availableOps = getOpsForField(field);

  const handleFieldChange = (f: RuleField) => {
    setField(f);
    const ops = getOpsForField(f);
    if (!ops.includes(operator)) setOperator(ops[0]);
  };

  const isBool = operator === "is_true" || operator === "is_false";

  const handleSave = () => {
    if (!name.trim()) { setError("Give the rule a name."); return; }
    if (!isBool && !value.trim()) { setError("Fill in the value to compare with."); return; }
    if (NUMERIC_FIELDS.has(field) && !Number.isFinite(Number(value))) { setError("The value must be a number, like 1000."); return; }

    const newRule: Rule = {
      id: uuid(),
      name: name.trim(),
      field,
      operator,
      value: isBool ? "" : value,
      points,
      enabled: true,
    };
    saveRules([...rules, newRule]);
    onSave();
  };

  return (
    <div className="card p-5">
      <h3 className="text-sm font-semibold text-white/80 mb-4">New Rule</h3>
      {error && (
        <div className="flex items-center gap-2 text-sm text-[#ef4444] mb-3">
          <AlertCircle size={14} /> {error}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        <div>
          <label className="block text-xs font-semibold text-[#8b8b94] mb-1">Name</label>
          <input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. High following" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#8b8b94] mb-1">Field</label>
          <select className="select w-full" value={field} onChange={(e) => handleFieldChange(e.target.value as RuleField)}>
            {FIELD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#8b8b94] mb-1">Operator</label>
          <select className="select w-full" value={operator} onChange={(e) => setOperator(e.target.value as RuleOperator)}>
            {availableOps.map((op) => (
              <option key={op} value={op}>{OPERATOR_OPTIONS.find((o) => o.value === op)?.label || op}</option>
            ))}
          </select>
        </div>
        {!isBool && (
          <div>
            <label className="block text-xs font-semibold text-[#8b8b94] mb-1">Value</label>
            <input
              className="input w-full"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={NUMERIC_FIELDS.has(field) ? "e.g. 2000" : "e.g. bot"}
            />
          </div>
        )}
        <div>
          <label className="block text-xs font-semibold text-[#8b8b94] mb-1">Points</label>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={1}
              max={50}
              value={points}
              onChange={(e) => setPoints(parseInt(e.target.value))}
              className="flex-1 accent-[#6366f1]"
            />
            <span className="text-sm font-mono font-semibold text-white w-6 text-right">{points}</span>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary" onClick={handleSave}>
          <Plus size={14} /> Add Rule
        </button>
        <button className="btn btn-ghost" onClick={onSave}>Cancel</button>
      </div>
    </div>
  );
}
