"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  clearAll, deleteFollowers, exportBackup, getBatches, getDashboardStats, getFollowers, getRules, getWhitelist,
  importBackup, importFollowers, resetRules, saveRules, scoreAll, subscribe, updateFollower,
} from "@/lib/store";
import type { Follower, ImportBatch, Rule, WhitelistEntry } from "@/lib/types";

// What the server draws before the browser's saved data is available.
const NO_FOLLOWERS: Follower[] = [];
const NO_RULES: Rule[] = [];
const NO_BATCHES: ImportBatch[] = [];
const NO_WHITELIST: WhitelistEntry[] = [];

/** Saved data that redraws the page whenever anything changes it, including other tabs. */
export function useData() {
  const followers = useSyncExternalStore(subscribe, getFollowers, () => NO_FOLLOWERS);
  const rules = useSyncExternalStore(subscribe, getRules, () => NO_RULES);
  const batches = useSyncExternalStore(subscribe, getBatches, () => NO_BATCHES);
  const whitelist = useSyncExternalStore(subscribe, getWhitelist, () => NO_WHITELIST);
  const loading = useSyncExternalStore(subscribe, () => false, () => true);
  const stats = useMemo(() => getDashboardStats(followers), [followers]);

  return {
    followers, rules, batches, whitelist, loading, stats,
    scoreAll, updateFollower, deleteFollowers, importFollowers, saveRules, resetRules, clearAll,
    backup: exportBackup, restore: importBackup,
  };
}
