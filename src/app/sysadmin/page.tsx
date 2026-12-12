"use client";

import React, { useEffect, useState } from "react";
import { Shield, CheckCircle2, Ban, RefreshCw, Activity } from "lucide-react";

interface UserRow {
  id: string;
  name: string | null;
  email: string;
  role: string;
  status: string;
  adminApproved: boolean;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  role: string | null;
  targetEntity: string;
  targetEntityId: string | null;
  createdAt: string;
}

export default function SysAdminPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [health, setHealth] = useState<{ pendingJobs: number; failedJobs: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/sysadmin/overview");
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
        setAuditLogs(data.auditLogs || []);
        setHealth(data.systemHealth || null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const updateUser = async (
    userId: string,
    payload: { adminApproved?: boolean; status?: "ACTIVE" | "SUSPENDED"; verifyOrganization?: boolean }
  ) => {
    setMessage(null);
    const res = await fetch(`/api/sysadmin/users/${userId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok) {
      setMessage(`Updated user ${data.user.email}`);
      await loadData();
    } else {
      setMessage(data.error || "Failed to update user");
    }
  };

  const runJobs = async () => {
    const res = await fetch("/api/sysadmin/jobs", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setMessage(`Processed ${data.processed} background jobs (${data.failed} failed).`);
      await loadData();
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 uppercase tracking-wider">
            <Shield className="w-4 h-4" />
            System Administration
          </div>
          <h1 className="font-display font-bold text-2xl text-charcoal-800 mt-1">
            Platform Governance & Health
          </h1>
        </div>

        <button
          onClick={runJobs}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Run Pending Jobs
        </button>
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
          {message}
        </div>
      )}

      {health && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-border">
            <p className="text-xs text-muted">Total Users</p>
            <p className="text-2xl font-bold text-charcoal-800 mt-1">{users.length}</p>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-border">
            <p className="text-xs text-muted">Pending Background Jobs</p>
            <p className="text-2xl font-bold text-charcoal-800 mt-1">{health.pendingJobs}</p>
          </div>
          <div className="bg-white p-5 rounded-2xl border border-border">
            <p className="text-xs text-muted flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-emerald-700" />
              Failed Background Jobs
            </p>
            <p className="text-2xl font-bold text-charcoal-800 mt-1">{health.failedJobs}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-border overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="font-display font-bold text-base text-charcoal-800">
            Accounts & Approvals
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sage-50 text-charcoal-700 border-b border-border">
              <tr>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Approved</th>
                <th className="px-4 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted">
                    Loading system records...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium text-charcoal-800">{u.email}</td>
                    <td className="px-4 py-3">{u.role}</td>
                    <td className="px-4 py-3">{u.status}</td>
                    <td className="px-4 py-3">{u.adminApproved ? "Yes" : "Pending"}</td>
                    <td className="px-4 py-3 flex items-center gap-2">
                      {!u.adminApproved && (
                        <button
                          onClick={() =>
                            updateUser(u.id, { adminApproved: true, verifyOrganization: true })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Approve
                        </button>
                      )}
                      {u.status === "ACTIVE" ? (
                        <button
                          onClick={() => updateUser(u.id, { status: "SUSPENDED" })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 text-white hover:bg-red-700"
                        >
                          <Ban className="w-3 h-3" />
                          Suspend
                        </button>
                      ) : (
                        <button
                          onClick={() => updateUser(u.id, { status: "ACTIVE" })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sage-200 text-charcoal-800 hover:bg-sage-300"
                        >
                          Restore
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-border overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="font-display font-bold text-base text-charcoal-800">
            Recent Audit Logs
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-sage-50 text-charcoal-700 border-b border-border">
              <tr>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Entity</th>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 font-mono text-[11px]">{log.action}</td>
                  <td className="px-4 py-2.5">{log.role || "-"}</td>
                  <td className="px-4 py-2.5">
                    {log.targetEntity} {log.targetEntityId ? `(${log.targetEntityId})` : ""}
                  </td>
                  <td className="px-4 py-2.5 text-muted">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
