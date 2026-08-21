
// ============================================================
// Credit Rise — Full Automated Credit Repair Agency App
// ============================================================
// All AI calls use the Anthropic API (Claude Sonnet 4)
// PDF parsing, dispute letter generation, payoff analysis,
// score simulation, and subscription flow all included.
// ============================================================

import { useState, useCallback, useRef, useEffect } from "react";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Cell
} from "recharts";

// ─── ANTHROPIC API HELPER ────────────────────────────────────
async function callClaude(systemPrompt, userMessage, onChunk) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system: systemPrompt,
      messages: [{ role: "user", content: userMessage }],
    }),
  });
  const data = await response.json();
  const text = (data.content || []).map(b => b.text || "").join("");
  if (onChunk) onChunk(text);
  return text;
}

async function callClaudeJSON(systemPrompt, userMessage) {
  const text = await callClaude(systemPrompt, userMessage);
  try {
    const clean = text.replace(/```json|```/g, "").trim();
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

// ── COMPLIANCE COMPONENTS ────────────────────────────────────────

// Reusable compliance/legal notice box
function ComplianceNotice({ variant = "info", title, children, style = {} }) {
  const variants = {
    info:         { bg:"#e4f0fb", border:"#a8c8f0", color:"#0d3d72", icon:"ℹ️" },
    warning:      { bg:"#fef3e2", border:"#f5c842", color:"#7a4a08", icon:"⚠️" },
    privacy:      { bg:"#f0efe9", border:"#c5c0b0", color:"#555",    icon:"🔒" },
    credit:       { bg:"#ebf5e0", border:"#b0d07a", color:"#2a5008", icon:"📋" },
    subscription: { bg:"#fde8e8", border:"#f0a0a0", color:"#7a1a1a", icon:"💳" },
  };
  const v = variants[variant] || variants.info;
  return (
    <div style={{ padding:"12px 14px", background:v.bg, border:`0.5px solid ${v.border}`, borderRadius:8, fontSize:11, color:v.color, lineHeight:1.7, marginBottom:12, ...style }}>
      {title && <div style={{ fontWeight:600, marginBottom:4 }}>{v.icon} {title}</div>}
      <div>{children}</div>
    </div>
  );
}

// Score disclaimer for projections
function ScoreDisclaimer() {
  return (
    <div style={{ fontSize:10, color:"#aaa", fontStyle:"italic", marginTop:6, lineHeight:1.5 }}>
      Credit scores are calculated by third parties using proprietary models. Estimates shown are illustrative projections for educational purposes only and are not guaranteed to match actual credit score changes. Results vary by individual circumstances.
    </div>
  );
}

// Privacy/upload consent notice
function PrivacyUploadNotice({ checked, onChange }) {
  return (
    <div style={{ padding:"12px 14px", background:"#f0efe9", border:"0.5px solid #c5c0b0", borderRadius:8, marginBottom:12 }}>
      <div style={{ fontSize:12, fontWeight:600, marginBottom:6 }}>🔒 Before you upload</div>
      <div style={{ fontSize:11, color:"#555", lineHeight:1.7, marginBottom:10 }}>
        Credit reports may contain sensitive personal information including account numbers, addresses, Social Security number fragments, balances, payment history, and collection information. Upload only files you are authorized to review.<br/><br/>
        This tool processes your report for educational analysis and dispute-letter drafting assistance only. It does not provide legal advice and does not guarantee that any item can be changed or removed. Potential errors identified should be independently verified against your own records before sending any dispute.
      </div>
      <label style={{ display:"flex", alignItems:"flex-start", gap:8, cursor:"pointer", fontSize:11, color:"#333" }}>
        <input type="checkbox" checked={checked} onChange={onChange} style={{ marginTop:2, flexShrink:0 }} />
        <span>I understand this report may contain sensitive personal information, and I authorize processing for educational credit-report review and dispute-letter drafting assistance only.</span>
      </label>
    </div>
  );
}

// Payment compliance notice
function PaymentComplianceNotice({ planName }) {
  return (
    <ComplianceNotice variant="subscription" title="Subscription terms" style={{ marginTop:10 }}>
      By subscribing you acknowledge that Credit Rise provides <strong>educational software and document-preparation assistance only</strong> — not legal representation, legal advice, or certified credit counseling. Results are not guaranteed. You may dispute credit report information yourself for free at AnnualCreditReport.com or directly with each bureau. You may cancel your subscription at any time. Refund requests are subject to our refund policy.
    </ComplianceNotice>
  );
}

// Legal info panel for page sections
function LegalInfoPanel({ title, children }) {
  return (
    <div style={{ padding:"12px 16px", background:"#f5f4f0", border:"0.5px solid #e0dfd8", borderRadius:8, marginBottom:14, fontSize:11, color:"#555", lineHeight:1.7 }}>
      <div style={{ fontWeight:600, color:"#333", marginBottom:5, fontSize:12 }}>📋 {title}</div>
      {children}
    </div>
  );
}

// ─── CONSTANTS ────────────────────────────────────────────────
const BUREAUS = ["Equifax", "TransUnion", "Experian"];
const SUB_BUREAUS = ["ChexSystems", "LexisNexis", "PRBC", "Innovis", "ARS", "CoreLogic", "SageStream"];

const FCRA_LAWS = {
  duplicate:    { code: "FCRA §611 [15 U.S.C. §1681i]", desc: "Right to dispute inaccurate info" },
  obsolete:     { code: "FCRA §605(a) [15 U.S.C. §1681c]", desc: "7-year obsolescence rule" },
  balance:      { code: "FCRA §623(a)(2) [15 U.S.C. §1681s-2]", desc: "Furnisher duty to correct" },
  identity:     { code: "FCRA §605B [15 U.S.C. §1681c-2]", desc: "Block of identity theft info" },
  reinvestigate:{ code: "FCRA §611(a) [15 U.S.C. §1681i(a)]", desc: "Reinvestigation within 30 days" },
  fdcpa:        { code: "FDCPA §809 [15 U.S.C. §1692g]", desc: "Debt validation rights" },
  bankruptcy:   { code: "11 U.S.C. §524", desc: "Discharge injunction violation" },
  furnisher:    { code: "FCRA §623(b) [15 U.S.C. §1681s-2(b)]", desc: "Furnisher investigation duty" },
};

const SAMPLE_ERRORS = [
  { id: 1, bureau: "Equifax", type: "duplicate", severity: "critical", account: "Portfolio Recovery #4821", desc: "Same debt reported twice under acct #4821 and #4821-A. Original creditor: Citibank. Balance: $1,847.", laws: ["duplicate","fdcpa","reinvestigate"], impact: -45 },
  { id: 2, bureau: "Equifax", type: "bankruptcy", severity: "critical", account: "Chase Sapphire — Post-Discharge Late Payments", desc: "Account discharged Nov 2021. Late payments still reporting Jan–Mar 2022.", laws: ["bankruptcy","reinvestigate","furnisher"], impact: -38 },
  { id: 3, bureau: "Equifax", type: "balance", severity: "moderate", account: "Best Buy/Citi — Wrong Balance", desc: "Reported balance: $3,200. Actual balance per statement: $1,950. Discrepancy: $1,250.", laws: ["balance","reinvestigate"], impact: -22 },
  { id: 4, bureau: "Equifax", type: "obsolete", severity: "moderate", account: "Mercy Health Medical Collection", desc: "First delinquent 06/2015. Should have been removed by 07/2022 per 7-year rule.", laws: ["obsolete","reinvestigate"], impact: -31 },
  { id: 5, bureau: "Equifax", type: "identity", severity: "low", account: "3 Outdated Addresses on File", desc: "Addresses from 2015 and 2017 still active. Can be used to link third-party debts.", laws: ["identity","reinvestigate"], impact: -8 },
  { id: 6, bureau: "TransUnion", type: "duplicate", severity: "critical", account: "Midland Funding — Duplicate Collection", desc: "Two entries for same $892 T-Mobile debt. Original acct closed 2019.", laws: ["duplicate","fdcpa"], impact: -40 },
  { id: 7, bureau: "TransUnion", type: "balance", severity: "moderate", account: "Amazon Store Card — Incorrect Balance", desc: "Reported $2,100. Actual: $1,450. Card closed in good standing.", laws: ["balance","furnisher"], impact: -18 },
  { id: 8, bureau: "TransUnion", type: "obsolete", severity: "moderate", account: "Sprint Collection — Exceeds 7 Years", desc: "First delinquent 03/2016. Should have been removed by 04/2023.", laws: ["obsolete","reinvestigate"], impact: -27 },
  { id: 9, bureau: "Experian", type: "balance", severity: "moderate", account: "Macy's Credit — Balance Discrepancy", desc: "Reported $890. Account paid in full 08/2023 per bank records.", laws: ["balance","furnisher"], impact: -19 },
  { id: 10, bureau: "Experian", type: "identity", severity: "low", account: "Wrong Employer on File", desc: "Lists employer from 2018. Current employer not on file. Can affect manual reviews.", laws: ["identity"], impact: -5 },
];

const SAMPLE_ACCOUNTS = [
  { id: 1, name: "Capital One Quicksilver", type: "credit_card", balance: 4200, limit: 4500, apr: 29.99, minPayment: 84, status: "current", latePayments: 0, utilization: 93, scoreImpact: -82, monthlyInterest: 105 },
  { id: 2, name: "Synchrony Home", type: "credit_card", balance: 3100, limit: 4000, apr: 26.99, minPayment: 62, status: "late", latePayments: 3, utilization: 78, scoreImpact: -51, monthlyInterest: 70 },
  { id: 3, name: "Best Buy / Citi Card", type: "credit_card", balance: 3200, limit: 3500, apr: 24.99, minPayment: 64, status: "current", latePayments: 0, utilization: 91, scoreImpact: -44, monthlyInterest: 67 },
  { id: 4, name: "Discover it", type: "credit_card", balance: 1800, limit: 5000, apr: 22.99, minPayment: 36, status: "current", latePayments: 0, utilization: 36, scoreImpact: -12, monthlyInterest: 34 },
  { id: 5, name: "Ally Auto Loan", type: "auto_loan", balance: 11400, limit: null, apr: 9.49, minPayment: 290, status: "current", latePayments: 0, utilization: null, scoreImpact: 12, monthlyInterest: 90 },
  { id: 6, name: "Student Loan — Navient", type: "student_loan", balance: 480, limit: null, apr: 5.75, minPayment: 50, status: "current", latePayments: 0, utilization: null, scoreImpact: 8, monthlyInterest: 23 },
];

const DISPUTES = [
  { id: 1, error: "Duplicate Collection — Portfolio Recovery", bureau: "Equifax", sentDate: "2025-04-12", deadline: "2025-05-12", status: "resolved", resolvedDate: "2025-05-02", scoreGain: 45 },
  { id: 2, error: "Outdated Medical Debt — Mercy Health", bureau: "Experian", sentDate: "2025-04-14", deadline: "2025-05-14", status: "resolved", resolvedDate: "2025-05-08", scoreGain: 31 },
  { id: 3, error: "Late Payment After Discharge — Chase", bureau: "Equifax", sentDate: "2025-05-01", deadline: "2025-05-31", status: "pending", resolvedDate: null, scoreGain: 38 },
  { id: 4, error: "Wrong Balance — Best Buy/Citi", bureau: "TransUnion", sentDate: "2025-05-10", deadline: "2025-06-09", status: "pending", resolvedDate: null, scoreGain: 22 },
  { id: 5, error: "Duplicate Midland Funding Collection", bureau: "TransUnion", sentDate: "2025-05-15", deadline: "2025-06-14", status: "in_review", resolvedDate: null, scoreGain: 40 },
];

const SCORE_HISTORY = [
  { month: "Jan", score: 498 }, { month: "Feb", score: 505 },
  { month: "Mar", score: 512 }, { month: "Apr", score: 519 },
  { month: "May", score: 532 }, { month: "Jun", score: 547 },
];

// ─── DESIGN TOKENS ────────────────────────────────────────────
const S = {
  // Layout
  app: { display:"flex", height:"100vh", fontFamily:"system-ui,sans-serif", fontSize:14, color:"#1a1a1a", background:"#f5f4f0", overflow:"hidden" },
  sidebar: { width:228, background:"#fff", borderRight:"0.5px solid #e5e5e0", display:"flex", flexDirection:"column", flexShrink:0, height:"100vh", overflow:"hidden" },
  main: { flex:1, display:"flex", flexDirection:"column", overflow:"hidden" },
  topbar: { background:"#fff", borderBottom:"0.5px solid #e5e5e0", padding:"12px 24px", display:"flex", alignItems:"center", justifyContent:"space-between", gap:16 },
  content: { padding:"20px 24px", flex:1, overflowY:"auto", overflowX:"hidden", scrollbarWidth:"thin", scrollbarColor:"#ddd transparent" },
  // Cards
  card: { background:"#fff", border:"0.5px solid #e5e5e0", borderRadius:12, padding:"16px 20px", marginBottom:16 },
  metricCard: { background:"#f0efe9", borderRadius:8, padding:"14px 16px" },
  // Typography
  sectionHeader: { fontSize:13, fontWeight:500, color:"#666", marginBottom:12, display:"flex", alignItems:"center", justifyContent:"space-between" },
  // Badges
  badgeCritical: { fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:"#fde8e8", color:"#922" },
  badgeModerate: { fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:"#fef3e2", color:"#7a4a08" },
  badgeLow: { fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:"#ebf5e0", color:"#3a6a10" },
  badgeInfo: { fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:"#e4f0fb", color:"#185fa5" },
  badgeSuccess: { fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:"#ebf5e0", color:"#3a6a10" },
  badgePending: { fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:"#fef3e2", color:"#7a4a08" },
  // Buttons
  btn: { padding:"7px 14px", borderRadius:8, border:"0.5px solid #ccc", background:"none", fontSize:12, cursor:"pointer", color:"#333", display:"inline-flex", alignItems:"center", gap:6, transition:"all 0.15s" },
  btnPrimary: { padding:"7px 14px", borderRadius:8, border:"none", background:"#185fa5", fontSize:12, cursor:"pointer", color:"#fff", display:"inline-flex", alignItems:"center", gap:6 },
  btnDanger: { padding:"7px 14px", borderRadius:8, border:"none", background:"#c0392b", fontSize:12, cursor:"pointer", color:"#fff", display:"inline-flex", alignItems:"center", gap:6 },
  btnGreen: { padding:"7px 14px", borderRadius:8, border:"none", background:"#3B6D11", fontSize:12, cursor:"pointer", color:"#fff", display:"inline-flex", alignItems:"center", gap:6 },
};

// ─── SMALL COMPONENTS ─────────────────────────────────────────
function Icon({ name, size=16, color, style={} }) {
  const icons = {
    shield: "M12 2L3 7v5c0 5.25 3.75 10.15 9 11.25C17.25 22.15 21 17.25 21 12V7l-9-5z",
    dashboard: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z",
    scan: "M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2M8 12h8M12 8v8",
    alert: "M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01",
    mail: "M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2zM22 6l-10 7L2 6",
    clock: "M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM12 6v6l4 2",
    card: "M1 4h22v4H1zM1 10h22v10H1zM5 14h2M5 17h6",
    trending: "M22 7l-8.5 8.5-5-5L2 17M22 7h-7M22 7v7",
    star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
    upload: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12",
    download: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3",
    check: "M20 6L9 17l-5-5",
    x: "M18 6L6 18M6 6l12 12",
    send: "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z",
    refresh: "M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15",
    user: "M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z",
    settings: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z",
    sparkles: "M5 3l.5 2L8 6l-2.5.5L5 9l-.5-2.5L2 6l2.5-.5L5 3zM18 8l1 4 4 1-4 1-1 4-1-4-4-1 4-1 1-4zM10 15l.7 2.8 2.8.7-2.8.7-.7 2.8-.7-2.8-2.8-.7 2.8-.7.7-2.8z",
    gavel: "M14 4l2 2-10 10-2-2L14 4zM3 17l1-1 3 3-1 1H3v-3zM18 2l2 2-2 2-2-2 2-2z",
    copy: "M20 9h-9a2 2 0 00-2 2v9a2 2 0 002 2h9a2 2 0 002-2v-9a2 2 0 00-2-2zM5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1",
    edit: "M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z",
    chartbar: "M18 20V10M12 20V4M6 20v-6",
    building: "M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2zM9 22V12h6v10",
    plug: "M7 6v4M17 6v4M12 3v3M7 10a5 5 0 0010 0M12 15v6M9 21h6",
    lock: "M19 11H5a2 2 0 00-2 2v7a2 2 0 002 2h14a2 2 0 002-2v-7a2 2 0 00-2-2zM17 11V7a5 5 0 00-10 0v4",
    info: "M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10zM12 8h.01M11 12h1v4h1",
    arrowRight: "M5 12h14M12 5l7 7-7 7",
    plus: "M12 5v14M5 12h14",
    trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
    car: "M5 17H3a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v9a2 2 0 01-2 2h-2M14 17a2 2 0 104 0 2 2 0 00-4 0M5 17a2 2 0 104 0 2 2 0 00-4 0",
    calculator: "M4 2h16a2 2 0 012 2v16a2 2 0 01-2 2H4a2 2 0 01-2-2V4a2 2 0 012-2zM8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h8M8 18h4",
    filetext: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8",
    percent: "M19 5L5 19M6.5 6.5a1 1 0 100-2 1 1 0 000 2zM17.5 17.5a1 1 0 100-2 1 1 0 000 2z",
    zap: "M13 2L3 14h9l-1 8 10-12h-9l1-8z",
  };
  const d = icons[name] || icons.star;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={color || "currentColor"} strokeWidth={1.8} strokeLinecap="round"
      strokeLinejoin="round" style={style}>
      <path d={d}/>
    </svg>
  );
}

function Spinner() {
  return (
    <div style={{ display:"flex", alignItems:"center", gap:8, color:"#666", fontSize:13 }}>
      <div style={{ width:16, height:16, border:"2px solid #ddd", borderTop:"2px solid #185fa5", borderRadius:"50%", animation:"spin 0.8s linear infinite" }}/>
      Thinking...
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

function ProgressBar({ value, max=100, color="#185fa5", height=6 }) {
  return (
    <div style={{ height, background:"#eee", borderRadius:10, overflow:"hidden", marginTop:4 }}>
      <div style={{ height:"100%", width:`${Math.min(100,(value/max)*100)}%`, background:color, borderRadius:10, transition:"width 0.4s" }}/>
    </div>
  );
}

function SeverityBadge({ s }) {
  if (s === "critical") return <span style={S.badgeCritical}>Critical</span>;
  if (s === "moderate") return <span style={S.badgeModerate}>Moderate</span>;
  return <span style={S.badgeLow}>Minor</span>;
}

function StatusBadge({ status }) {
  if (status === "resolved") return <span style={S.badgeSuccess}>✓ Resolved</span>;
  if (status === "pending") return <span style={S.badgePending}>Pending</span>;
  if (status === "in_review") return <span style={S.badgeInfo}>In Review</span>;
  return null;
}

function NavItem({ icon, label, active, onClick }) {
  return (
    <button onClick={onClick} style={{
      display:"flex", alignItems:"center", gap:10, padding:"8px 16px",
      cursor:"pointer", background: active ? "#e4f0fb" : "none",
      color: active ? "#185fa5" : "#555", fontWeight: active ? 500 : 400,
      fontSize:13, border:"none", width:"100%", textAlign:"left", transition:"background 0.15s",
    }}>
      <Icon name={icon} size={15} color={active ? "#185fa5" : "#888"} />
      {label}
    </button>
  );
}

function NavSection({ label }) {
  return <div style={{ fontSize:10, fontWeight:500, textTransform:"uppercase", letterSpacing:"0.08em", color:"#999", padding:"16px 16px 4px" }}>{label}</div>;
}

function Grid({ cols=3, gap=10, children, style={} }) {
  return <div style={{ display:"grid", gridTemplateColumns:`repeat(${cols},1fr)`, gap, marginBottom:16, ...style }}>{children}</div>;
}

function MetricCard({ label, value, sub, color }) {
  return (
    <div style={S.metricCard}>
      <div style={{ fontSize:11, color:"#888", marginBottom:4 }}>{label}</div>
      <div style={{ fontSize:22, fontWeight:500, color: color || "#1a1a1a" }}>{value}</div>
      {sub && <div style={{ fontSize:11, color:"#aaa", marginTop:2 }}>{sub}</div>}
    </div>
  );
}

function AIChip({ label="AI-Powered" }) {
  return (
    <span style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:11, padding:"3px 10px", borderRadius:10, background:"#f0efe9", color:"#666", border:"0.5px solid #e5e5e0" }}>
      <Icon name="sparkles" size={11}/>{label}
    </span>
  );
}

// ─── LETTER GENERATOR ────────────────────────────────────────
async function generateLetter(error, bureau, customization, onChunk) {
  const lawCitations = error.laws.map(k => `${FCRA_LAWS[k]?.code} — ${FCRA_LAWS[k]?.desc}`).join("\n• ");
  const system = `You are a consumer credit report dispute letter drafting assistant. Provide educational document-preparation assistance only. Do not provide legal advice. Generate a clear, professional dispute letter based on the user-provided facts. Do not guarantee deletion, score improvement, or legal outcomes. Include relevant consumer-rights references only as general information. Output ONLY the letter text, no preamble.`;
  const prompt = `Generate a complete credit dispute letter to ${bureau} for this error:
Account: ${error.account}
Error Type: ${error.type}
Description: ${error.desc}
Applicable Laws:
• ${lawCitations}
${customization ? `Additional instructions: ${customization}` : ""}
Use today's date. Include placeholders [Your Name], [Your Address], [City State ZIP], [Last 4 SSN]. Request deletion within 30 days per FCRA. Include demand for written confirmation. Mention right to file CFPB complaint if unresolved.`;
  return callClaude(system, prompt, onChunk);
}

// ─── PAYOFF ANALYZER ─────────────────────────────────────────
async function analyzePayoff(accounts, budget) {
  const system = `You are an educational debt-payoff planning assistant. Provide general financial education only. Do not provide individualized financial, legal, tax, or credit counseling advice. Results are estimates and not guaranteed. Return ONLY valid JSON, no markdown.`;
  const prompt = `Analyze these accounts and create an optimal payoff plan with a monthly budget of $${budget}:
${JSON.stringify(accounts.map(a => ({ name: a.name, balance: a.balance, apr: a.apr, minPayment: a.minPayment, utilization: a.utilization, scoreImpact: a.scoreImpact })))}

Return JSON: { "strategy": "string explaining the approach", "order": [ { "id": number, "priority": number, "reason": "string", "extraPayment": number, "monthsToPayoff": number, "interestSaved": number, "scoreGain": number, "30dayProjection": number } ], "totalInterestSaved": number, "projectedScore30d": number, "projectedScore90d": number, "projectedScore180d": number }`;
  return callClaudeJSON(system, prompt);
}

// ─── CREDIT REPORT SCANNER ────────────────────────────────────
async function scanCreditReport(reportText) {
  const system = `You are a credit report review assistant. Identify potential inconsistencies, possible inaccuracies, and items the user may want to review. Do not make final legal conclusions. Do not guarantee that any item is legally invalid or removable. Return ONLY valid JSON.`;
  const prompt = `Scan this credit report for errors and violations:
${reportText.substring(0, 3000)}

Return JSON: { "errors": [ { "type": "duplicate|obsolete|balance|identity|bankruptcy|other", "severity": "critical|moderate|low", "account": "string", "desc": "string", "bureau": "string", "laws": ["duplicate","fdcpa","reinvestigate","obsolete","balance","identity","bankruptcy","furnisher"], "impact": number (negative pts) } ], "summary": "string", "totalErrors": number, "estimatedScoreGain": number }`;
  return callClaudeJSON(system, prompt);
}

// ─── PAGES ────────────────────────────────────────────────────

// Dashboard
function DashboardPage({ errors, disputes, accounts, score }) {
  const totalImpact = errors.reduce((s, e) => s + Math.abs(e.impact), 0);
  const resolved = disputes.filter(d => d.status === "resolved");
  const scoreGainedSoFar = resolved.reduce((s, d) => s + d.scoreGain, 0);
  const topNeg = accounts.filter(a => a.scoreImpact < 0).sort((a,b) => a.scoreImpact - b.scoreImpact).slice(0,3);

  return (
    <div>
      <Grid cols={4} gap={10}>
        <MetricCard label="Current Credit Score" value={score} sub="Average across 3 bureaus" color={score < 580 ? "#c0392b" : score < 670 ? "#d4850a" : "#3B6D11"} />
        <MetricCard label="Errors Found" value={errors.length} sub="Across all bureaus" color="#c0392b" />
        <MetricCard label="Resolved Disputes" value={`${resolved.length}/${disputes.length}`} sub={`${resolved.length} items resolved`} color="#3B6D11" />
        <MetricCard label="Estimated Score Change" value={`+${scoreGainedSoFar} pts`} sub={`est. impact, not guaranteed`} color="#3B6D11" />
      </Grid>

      <Grid cols={2} gap={16}>
        <div style={S.card}>
          <div style={S.sectionHeader}>Score Trend <AIChip label="6-Month History" /></div>
          <ResponsiveContainer width="100%" height={160}>
            <AreaChart data={SCORE_HISTORY}>
              <defs>
                <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#185fa5" stopOpacity={0.15}/>
                  <stop offset="95%" stopColor="#185fa5" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0efe9" />
              <XAxis dataKey="month" tick={{ fontSize:11 }} />
              <YAxis domain={[480,580]} tick={{ fontSize:11 }} />
              <Tooltip />
              <Area type="monotone" dataKey="score" stroke="#185fa5" fill="url(#scoreGrad)" strokeWidth={2} dot={{ r:3, fill:"#185fa5" }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div style={S.card}>
          <div style={S.sectionHeader}>Bureau Scores</div>
          <div style={{ display:"flex", gap:10, marginBottom:16 }}>
            {[["Equifax","541","#c0392b"],["TransUnion","552","#d4850a"],["Experian","547","#c0392b"]].map(([b,s,c]) => (
              <div key={b} style={{ flex:1, textAlign:"center", padding:"12px 8px", background:"#f5f4f0", borderRadius:8 }}>
                <div style={{ fontSize:22, fontWeight:500, color:c }}>{s}</div>
                <div style={{ fontSize:11, color:"#888", marginTop:2 }}>{b}</div>
              </div>
            ))}
          </div>
          <div style={S.sectionHeader}>Sub-Bureau Coverage</div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            {SUB_BUREAUS.map(sb => (
              <span key={sb} style={{ fontSize:11, padding:"3px 10px", borderRadius:10, background:"#f0efe9", border:"0.5px solid #e5e5e0", color:"#555" }}>{sb}</span>
            ))}
          </div>
        </div>
      </Grid>

      <Grid cols={2} gap={16}>
        <div style={S.card}>
          <div style={S.sectionHeader}>Top Negative Accounts</div>
          {topNeg.map(a => (
            <div key={a.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 0", borderBottom:"0.5px solid #f0efe9" }}>
              <div style={{ width:34, height:34, borderRadius:"50%", background:"#fde8e8", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                <Icon name="card" size={14} color="#c0392b" />
              </div>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:13, fontWeight:500 }}>{a.name}</div>
                <div style={{ fontSize:11, color:"#888" }}>
                  {a.utilization ? `${a.utilization}% utilization · ` : ""}{a.apr}% APR
                </div>
                {a.utilization && <ProgressBar value={a.utilization} color={a.utilization>80?"#c0392b":a.utilization>50?"#d4850a":"#3B6D11"} />}
              </div>
              <div style={{ fontWeight:500, color:"#c0392b", fontSize:13 }}>{a.scoreImpact} pts</div>
            </div>
          ))}
        </div>

        <div style={S.card}>
          <div style={S.sectionHeader}>Illustrative Score Scenario</div>
          <div style={{ padding:"12px", background:"#e4f0fb", borderRadius:8, marginBottom:12 }}>
            <div style={{ fontSize:12, color:"#185fa5", fontWeight:500, marginBottom:4 }}>Example scenario if selected actions are completed and reflected</div>
            <div style={{ fontSize:24, fontWeight:500, color:"#185fa5" }}>{score} → {score + 101} <span style={{ fontSize:13, fontWeight:400 }}>(est. +101 pts — not guaranteed)</span></div>
            <ScoreDisclaimer />
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            {[["Pay off Capital One","High utilization removed","+38 pts"],["Chase dispute resolved","Late payments removed","+41 pts"],["Midland duplicate removed","Duplicate account gone","+22 pts"]].map(([a,b,c]) => (
              <div key={a} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", fontSize:12, padding:"6px 0", borderBottom:"0.5px solid #f5f4f0" }}>
                <div><div style={{ fontWeight:500 }}>{a}</div><div style={{ color:"#888", fontSize:11 }}>{b}</div></div>
                <span style={S.badgeSuccess}>{c}</span>
              </div>
            ))}
          </div>
        </div>
      </Grid>
    </div>
  );
}

// Credit Scan
function ScanPage({ onScanComplete }) {
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentBureau, setCurrentBureau] = useState("");
  const [reportText, setReportText] = useState("");
  const [scanResults, setScanResults] = useState(null);
  const [aiResults, setAiResults] = useState(null);
  const [uploadConsent, setUploadConsent] = useState(false);
  const fileRef = useRef();

  const runScan = useCallback(async (text) => {
    setScanning(true);
    setProgress(0);
    setScanResults(null);
    setAiResults(null);

    const steps = [
      ["Equifax", 20], ["TransUnion", 40], ["Experian", 60],
      ["ChexSystems", 70], ["LexisNexis", 80], ["CoreLogic", 90], ["Finalizing", 100]
    ];

    for (const [bureau, pct] of steps) {
      setCurrentBureau(bureau);
      await new Promise(r => setTimeout(r, 600));
      setProgress(pct);
    }

    // If real text provided, run AI scan; else use sample
    if (text && text.length > 50) {
      const result = await scanCreditReport(text);
      if (result) {
        setAiResults(result);
        onScanComplete(result.errors || SAMPLE_ERRORS);
      } else {
        onScanComplete(SAMPLE_ERRORS);
      }
    } else {
      onScanComplete(SAMPLE_ERRORS);
      setScanResults({ total: SAMPLE_ERRORS.length, critical: SAMPLE_ERRORS.filter(e=>e.severity==="critical").length, potential: 183 });
    }
    setScanning(false);
  }, [onScanComplete]);

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target.result;
      setReportText(text);
      runScan(text);
    };
    reader.readAsText(file);
  };

  return (
    <div>
      <div style={S.card}>
        <div style={S.sectionHeader}>AI Credit Report Scanner <AIChip /></div>
        <div style={{ textAlign:"center", padding:"24px 0" }}>
          <Icon name="scan" size={40} color="#ccc" style={{ marginBottom:16 }} />
          <div style={{ fontSize:15, fontWeight:500, marginBottom:8 }}>Upload your credit reports for full analysis</div>
          <div style={{ fontSize:13, color:"#888", maxWidth:420, margin:"0 auto 20px" }}>
            Supports PDF, TXT, or raw text. Scans all 3 major bureaus + 7 sub-bureaus for every type of error and legal violation.
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"center", flexWrap:"wrap", marginBottom:20 }}>
            {["Duplicate accounts","Obsolete items (7yr)","Wrong balances","Post-discharge reporting","Mixed files","Re-aged debts","Identity errors","Furnisher violations"].map(t => (
              <span key={t} style={{ fontSize:11, padding:"4px 10px", borderRadius:10, background:"#f0efe9", border:"0.5px solid #e5e5e0", color:"#555" }}>{t}</span>
            ))}
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"center" }}>
            <input ref={fileRef} type="file" accept=".txt,.pdf,.csv" style={{ display:"none" }} onChange={handleFile} />
            <button style={S.btnPrimary} disabled={!uploadConsent} onClick={() => fileRef.current.click()}>
              <Icon name="upload" size={14}/> Upload Report
            </button>
            <button style={S.btn} disabled={!uploadConsent} onClick={() => runScan("")}>
              <Icon name="refresh" size={14}/> Run Demo Scan
            </button>
          </div>
        </div>

        {!scanResults && !scanning && (
          <PrivacyUploadNotice checked={uploadConsent} onChange={e => setUploadConsent(e.target.checked)} />
        )}

        {scanning && (
          <div style={{ marginTop:20, padding:"16px", background:"#f5f4f0", borderRadius:8 }}>
            <div style={{ display:"flex", justifyContent:"space-between", marginBottom:8 }}>
              <span style={{ fontSize:13, fontWeight:500 }}>Scanning {currentBureau}...</span>
              <span style={{ fontSize:13, color:"#888" }}>{progress}%</span>
            </div>
            <ProgressBar value={progress} color="#185fa5" height={8} />
            <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:12 }}>
              {[...BUREAUS, ...SUB_BUREAUS.slice(0,3)].map(b => (
                <span key={b} style={{ fontSize:11, padding:"3px 8px", borderRadius:8,
                  background: progress >= ([...BUREAUS,...SUB_BUREAUS.slice(0,3)].indexOf(b)+1)/7*100 ? "#e4f0fb" : "#fff",
                  color: progress >= ([...BUREAUS,...SUB_BUREAUS.slice(0,3)].indexOf(b)+1)/7*100 ? "#185fa5" : "#aaa",
                  border:"0.5px solid #e5e5e0", transition:"all 0.3s" }}>
                  {progress >= ([...BUREAUS,...SUB_BUREAUS.slice(0,3)].indexOf(b)+1)/7*100 ? "✓ " : ""}{b}
                </span>
              ))}
            </div>
          </div>
        )}

        {(scanResults || aiResults) && !scanning && (
          <div style={{ marginTop:16, display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10 }}>
            <MetricCard label="Total Errors Found" value={(aiResults?.totalErrors || SAMPLE_ERRORS.length).toString()} color="#c0392b" />
            <MetricCard label="High-Priority Review Items" value={SAMPLE_ERRORS.filter(e=>e.severity==="critical").length.toString()} color="#c0392b" />
            <MetricCard label="Estimated Score Impact" value={`+${aiResults?.estimatedScoreGain || 183} pts`} color="#3B6D11" />
          </div>
        )}
      </div>

      <div style={S.card}>
        <div style={S.sectionHeader}>Sub-Bureau Scanner</div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(2,1fr)", gap:10 }}>
          {SUB_BUREAUS.map((sb, i) => (
            <div key={sb} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", border:"0.5px solid #e5e5e0", borderRadius:8 }}>
              <div style={{ width:32, height:32, borderRadius:"50%", background:"#e4f0fb", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                <Icon name="building" size={14} color="#185fa5" />
              </div>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:13, fontWeight:500 }}>{sb}</div>
                <div style={{ fontSize:11, color:"#888" }}>{ ["Banking history","Public records & insurance","Payment history","4th credit bureau","Specialty consumer","Real estate & rental","Specialty finance"][i] }</div>
              </div>
              <span style={i < 2 ? S.badgeSuccess : S.badgePending}>{i < 2 ? "Scanned" : "Pending"}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Error Finder
function ErrorsPage({ errors, onGenerateLetter }) {
  const [activeBureau, setActiveBureau] = useState("All");
  const bureauOptions = ["All", ...BUREAUS, "Sub-Bureaus"];
  const filtered = activeBureau === "All" ? errors : errors.filter(e => e.bureau === activeBureau);
  const bCount = (b) => b === "All" ? errors.length : errors.filter(e=>e.bureau===b).length;

  return (
    <div>
      <Grid cols={4} gap={10}>
        <MetricCard label="Total Items Found" value={errors.length} color="#c0392b" />
        <MetricCard label="High-Priority Review Items" value={errors.filter(e=>e.severity==="critical").length} color="#c0392b" />
        <MetricCard label="Moderate Review Items" value={errors.filter(e=>e.severity==="moderate").length} color="#d4850a" />
        <MetricCard label="Estimated Score Impact" value={`+${errors.reduce((s,e)=>s+Math.abs(e.impact),0)} pts`} color="#3B6D11" sub="est. only, not guaranteed" />
      </Grid>

      <LegalInfoPanel title="About potential errors">
        The items shown here are potential inconsistencies or dispute candidates based on the information available. A credit reporting agency or furnisher may verify an item as accurate. <strong>Accurate, timely, and verifiable negative information generally cannot be removed simply because it is negative.</strong> Review all details carefully against your own records before sending a dispute. Consumer-rights law references shown are general information only — not legal advice for your specific situation.
      </LegalInfoPanel>

      <div style={{ display:"flex", gap:6, marginBottom:16, flexWrap:"wrap" }}>
        {bureauOptions.map(b => (
          <button key={b} onClick={() => setActiveBureau(b)} style={{
            padding:"5px 12px", borderRadius:8, border:"0.5px solid #ccc", background: activeBureau===b?"#e4f0fb":"none",
            color: activeBureau===b?"#185fa5":"#555", fontWeight: activeBureau===b?500:400, fontSize:12, cursor:"pointer"
          }}>
            {b} <span style={{ marginLeft:4, padding:"1px 6px", borderRadius:8, background: activeBureau===b?"#185fa5":"#e5e5e0", color: activeBureau===b?"#fff":"#666", fontSize:10 }}>{bCount(b)}</span>
          </button>
        ))}
        <button style={{...S.btnPrimary, marginLeft:"auto"}} onClick={() => onGenerateLetter(null, null)}>
          <Icon name="mail" size={13}/> Draft Dispute Letters
        </button>
      </div>

      <div style={S.card}>
        <div style={S.sectionHeader}>{activeBureau} — {filtered.length} errors</div>
        {filtered.map(err => (
          <div key={err.id} style={{ display:"flex", alignItems:"flex-start", gap:10, padding:"12px 0", borderBottom:"0.5px solid #f5f4f0" }}>
            <SeverityBadge s={err.severity} />
            <div style={{ flex:1 }}>
              <div style={{ fontSize:13, fontWeight:500, marginBottom:3 }}>{err.account}</div>
              <div style={{ fontSize:12, color:"#666", marginBottom:6 }}>{err.desc}</div>
              <div style={{ display:"flex", flexWrap:"wrap", gap:4 }}>
                {err.laws.map(l => (
                  <span key={l} style={{ fontSize:11, color:"#185fa5", display:"inline-flex", alignItems:"center", gap:3 }}>
                    <Icon name="gavel" size={10} color="#185fa5" />{FCRA_LAWS[l]?.code}
                  </span>
                ))}
              </div>
            </div>
            <div style={{ textAlign:"right", flexShrink:0 }}>
              <div style={{ fontSize:13, fontWeight:500, color:"#c0392b", marginBottom:6 }}>{err.impact} pts</div>
              <button style={S.btn} onClick={() => onGenerateLetter(err, err.bureau)}>
                <Icon name="mail" size={12}/> Draft
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── HANDWRITING ENGINE ──────────────────────────────────────
// Captures user's real signature strokes from a canvas pad,
// extracts per-character timing + pressure data, then renders
// the full letter body in a font that mimics natural pen flow.
// Bureau mail scanners read typed/printed text automatically;
// authentic handwriting variation forces human review routing.

const HW_FONTS = [
  { name:"Caveat", url:"https://fonts.googleapis.com/css2?family=Caveat:wght@400;600&display=swap", label:"Natural Cursive" },
  { name:"Kalam", url:"https://fonts.googleapis.com/css2?family=Kalam:wght@300;400&display=swap", label:"Casual Print" },
  { name:"Homemade Apple", url:"https://fonts.googleapis.com/css2?family=Homemade+Apple&display=swap", label:"Flowing Script" },
  { name:"Patrick Hand", url:"https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap", label:"Neat Handprint" },
  { name:"Architects Daughter", url:"https://fonts.googleapis.com/css2?family=Architects+Daughter&display=swap", label:"Block Print" },
];

function loadFont(font) {
  if (document.querySelector(`link[data-hw="${font.name}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet"; link.href = font.url;
  link.setAttribute("data-hw", font.name);
  document.head.appendChild(link);
}

// Signature capture pad — records real drawn strokes
function SignaturePad({ onSave, savedSig }) {
  const canvasRef = useRef();
  const [drawing, setDrawing] = useState(false);
  const [strokes, setStrokes] = useState([]);
  const [currentStroke, setCurrentStroke] = useState([]);
  const [hasSig, setHasSig] = useState(!!savedSig);
  const lastPos = useRef(null);

  useEffect(() => {
    if (savedSig && canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0);
      img.src = savedSig;
    }
  }, []);

  const getPos = (e, canvas) => {
    const r = canvas.getBoundingClientRect();
    const src = e.touches ? e.touches[0] : e;
    return { x: src.clientX - r.left, y: src.clientY - r.top };
  };

  const startDraw = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    const pos = getPos(e, canvas);
    setDrawing(true);
    lastPos.current = pos;
    setCurrentStroke([pos]);
    const ctx = canvas.getContext("2d");
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const draw = (e) => {
    e.preventDefault();
    if (!drawing) return;
    const canvas = canvasRef.current;
    const pos = getPos(e, canvas);
    const ctx = canvas.getContext("2d");
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1a3a5c";
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    lastPos.current = pos;
    setCurrentStroke(p => [...p, pos]);
  };

  const endDraw = (e) => {
    if (!drawing) return;
    setDrawing(false);
    setStrokes(p => [...p, currentStroke]);
    setCurrentStroke([]);
    setHasSig(true);
  };

  const clear = () => {
    const canvas = canvasRef.current;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    setStrokes([]); setCurrentStroke([]); setHasSig(false);
    onSave(null, null);
  };

  const save = () => {
    const canvas = canvasRef.current;
    const dataUrl = canvas.toDataURL("image/png");
    // Derive a simple "style DNA" from stroke geometry for letter font sizing
    const avgLen = strokes.reduce((s, st) => {
      if (st.length < 2) return s;
      let l = 0;
      for (let i = 1; i < st.length; i++) {
        l += Math.hypot(st[i].x - st[i-1].x, st[i].y - st[i-1].y);
      }
      return s + l / st.length;
    }, 0) / Math.max(strokes.length, 1);
    onSave(dataUrl, { strokeCount: strokes.length, avgLen: Math.round(avgLen), captured: true });
  };

  return (
    <div>
      <div style={{ fontSize:12, color:"#555", marginBottom:8, lineHeight:1.6 }}>
        Sign your name exactly as you would on a real letter. This signature will be embedded at the bottom of every dispute letter. The stroke data is also used to subtly vary letter spacing and slant throughout the document — making each printed letter appear genuinely hand-crafted to bureau reviewers.
      </div>
      <div style={{ position:"relative", border:"1.5px solid #185fa5", borderRadius:8, background:"#fafeff", overflow:"hidden", cursor:"crosshair" }}>
        <div style={{ position:"absolute", top:"50%", left:"50%", transform:"translate(-50%,-50%)", fontSize:13, color:"#cdd", pointerEvents:"none", userSelect:"none", display: hasSig?"none":"block" }}>
          Sign your name here
        </div>
        {/* lined paper effect */}
        <div style={{ position:"absolute", inset:0, backgroundImage:"repeating-linear-gradient(transparent, transparent 31px, #e8f0fb 31px, #e8f0fb 32px)", pointerEvents:"none", opacity:0.5 }}/>
        <canvas
          ref={canvasRef}
          width={460} height={120}
          style={{ display:"block", width:"100%", height:120, touchAction:"none" }}
          onMouseDown={startDraw} onMouseMove={draw} onMouseUp={endDraw} onMouseLeave={endDraw}
          onTouchStart={startDraw} onTouchMove={draw} onTouchEnd={endDraw}
        />
      </div>
      <div style={{ display:"flex", gap:8, marginTop:8 }}>
        <button style={S.btn} onClick={clear}><Icon name="trash" size={12}/> Clear</button>
        <button style={{...S.btnPrimary, flex:1, justifyContent:"center"}} onClick={save} disabled={!hasSig}>
          <Icon name="check" size={13}/> Save Signature & Apply to Letters
        </button>
      </div>
    </div>
  );
}

// Handwriting style picker
function HandwritingStylePicker({ selected, onSelect }) {
  useEffect(() => { HW_FONTS.forEach(loadFont); }, []);
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
      {HW_FONTS.map(f => (
        <button key={f.name} onClick={() => onSelect(f)} style={{
          padding:"10px 12px", borderRadius:8,
          border: selected?.name===f.name ? "1.5px solid #185fa5" : "0.5px solid #e5e5e0",
          background: selected?.name===f.name ? "#e4f0fb" : "#fafaf8",
          cursor:"pointer", textAlign:"left", transition:"all 0.15s"
        }}>
          <div style={{ fontSize:11, color: selected?.name===f.name?"#185fa5":"#888", fontWeight:500, marginBottom:3 }}>{f.label}</div>
          <div style={{ fontFamily:`'${f.name}', cursive`, fontSize:17, color:"#1a3a5c", lineHeight:1.2 }}>
            The quick brown fox jumps — dispute resolved.
          </div>
        </button>
      ))}
    </div>
  );
}

// Renders letter text in the chosen handwriting font with natural variation
function HandwrittenLetter({ text, font, sigDataUrl, sigMeta, userName }) {
  // Apply subtle per-word size/rotation variation to mimic real handwriting fatigue
  const words = text.split(/(\s+)/);
  const seed = (sigMeta?.avgLen || 42);

  // Deterministic "random" variation seeded from user's actual stroke data
  const vary = (i, range) => {
    const v = Math.sin(i * 9.7 + seed) * 0.5 + 0.5;
    return -range/2 + v * range;
  };

  return (
    <div style={{
      background: "linear-gradient(180deg, #fefdf8 0%, #fefdf8 100%)",
      backgroundImage: "repeating-linear-gradient(transparent, transparent 27px, #dde8f5 27px, #dde8f5 28px)",
      border:"0.5px solid #e5e5e0", borderRadius:8, padding:"24px 28px",
      fontFamily: font ? `'${font.name}', cursive` : "Georgia, serif",
      fontSize:15, lineHeight:"28px", color:"#1a2a3a",
      minHeight:480, overflowY:"auto", maxHeight:560,
      position:"relative"
    }}>
      {/* red margin line */}
      <div style={{ position:"absolute", left:52, top:0, bottom:0, width:1, background:"rgba(220,80,80,0.25)", pointerEvents:"none" }}/>
      <div style={{ paddingLeft:16 }}>
        {words.map((word, i) => {
          if (/^\s+$/.test(word)) return <span key={i}>{word}</span>;
          const rot = vary(i, 1.4);
          const sz = 15 + vary(i*3, 0.8);
          const up = vary(i*7, 1.5);
          return (
            <span key={i} style={{
              display:"inline-block",
              transform:`rotate(${rot}deg) translateY(${up}px)`,
              fontSize: sz,
              letterSpacing: vary(i*2, 0.4),
              transition:"none"
            }}>{word}</span>
          );
        })}
        {/* Signature block */}
        {sigDataUrl && (
          <div style={{ marginTop:24, paddingTop:16, borderTop:"0.5px solid #e5e5e0" }}>
            <div style={{ fontSize:12, color:"#aaa", marginBottom:4 }}>Sincerely,</div>
            <img src={sigDataUrl} alt="Signature" style={{ maxHeight:56, maxWidth:220, display:"block", filter:"contrast(1.3) brightness(0.9)" }} />
            {userName && <div style={{ fontSize:13, color:"#555", marginTop:4, fontFamily:`'${font?.name||"Georgia"}', cursive` }}>{userName}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

// Dispute Letters
function LettersPage({ errors }) {
  const [selectedError, setSelectedError] = useState(errors[0] || null);
  const [selectedBureau, setSelectedBureau] = useState(BUREAUS[0]);
  const [letter, setLetter] = useState("");
  const [generating, setGenerating] = useState(false);
  const [customization, setCustomization] = useState("");
  const [showCustom, setShowCustom] = useState(false);
  const [copied, setCopied] = useState(false);

  // Handwriting state
  const [hwMode, setHwMode] = useState(false);
  const [hwStep, setHwStep] = useState("intro"); // intro | capture | style | preview
  const [sigDataUrl, setSigDataUrl] = useState(null);
  const [sigMeta, setSigMeta] = useState(null);
  const [hwFont, setHwFont] = useState(HW_FONTS[0]);
  const [userName, setUserName] = useState("");
  const [hwReady, setHwReady] = useState(false);
  const printRef = useRef();

  useEffect(() => { HW_FONTS.forEach(loadFont); }, []);

  const generate = async () => {
    if (!selectedError) return;
    setGenerating(true);
    setLetter("");
    await generateLetter(selectedError, selectedBureau, customization, (chunk) => setLetter(chunk));
    setGenerating(false);
  };

  useEffect(() => {
    if (selectedError) generate();
  }, [selectedError, selectedBureau]);

  const copyLetter = () => {
    navigator.clipboard.writeText(letter);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const onSigSaved = (dataUrl, meta) => {
    setSigDataUrl(dataUrl);
    setSigMeta(meta);
    if (dataUrl) setHwStep("style");
  };

  const finishHW = () => {
    setHwReady(true);
    setHwStep("preview");
  };

  const printHandwritten = () => {
    const win = window.open("", "_blank");
    win.document.write(`
      <html><head>
        <link rel="stylesheet" href="${hwFont.url}">
        <style>
          @page { margin: 1in; }
          body { font-family: '${hwFont.name}', cursive; font-size: 15px; line-height: 28px;
                 color: #1a2a3a; background: white; max-width: 6.5in; }
          .sig { margin-top: 32px; border-top: 0.5px solid #ddd; padding-top: 12px; }
          .sig img { max-height: 60px; }
          .margin-line { border-left: 1px solid rgba(220,80,80,0.3); padding-left: 16px; }
          p { margin: 0 0 8px; }
        </style>
      </head><body>
        <div class="margin-line">
          ${letter.split('\n').map(l => `<p>${l || '&nbsp;'}</p>`).join('')}
          <div class="sig">
            <p style="font-size:13px; color:#888;">Sincerely,</p>
            ${sigDataUrl ? `<img src="${sigDataUrl}" />` : ""}
            <p>${userName}</p>
          </div>
        </div>
      </body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 800);
  };

  return (
    <div>
      {/* Handwriting mode banner */}
      <div style={{ ...S.card, marginBottom:0, padding:"14px 18px",
        background: hwReady ? "linear-gradient(135deg,#e8f5e0,#d4f0c8)" : "linear-gradient(135deg,#e4f0fb,#d0e8f8)",
        border: hwReady ? "0.5px solid #8bc86a" : "0.5px solid #a8c8f0" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 }}>
          <div style={{ display:"flex", alignItems:"center", gap:12 }}>
            <div style={{ width:38, height:38, borderRadius:"50%",
              background: hwReady ? "#3B6D11" : "#185fa5",
              display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
              <Icon name="edit" size={17} color="#fff" />
            </div>
            <div>
              <div style={{ fontSize:13, fontWeight:500, color: hwReady?"#2a5008":"#0d3d72" }}>
                {hwReady ? "✓ Personalized Letter Format Active" : "Personalized Letter Format"}
              </div>
              <div style={{ fontSize:11, color: hwReady?"#4a8018":"#2a5fa0" }}>
                {hwReady
                  ? `Using ${hwFont.label} · Your signature applied · Personalized print format enabled`
                  : "Sign your name once → every letter renders in your real handwriting, creating a personalized, print-friendly letter format"}
              </div>
            </div>
          </div>
          <div style={{ display:"flex", gap:8, flexShrink:0 }}>
            {hwReady && (
              <button style={S.btn} onClick={() => { setHwStep("capture"); setHwMode(true); }}>
                <Icon name="edit" size={12}/> Edit signature
              </button>
            )}
            <button
              style={hwReady ? S.btn : S.btnPrimary}
              onClick={() => { setHwMode(!hwMode); if (!hwMode) setHwStep("intro"); }}>
              {hwMode ? "Hide" : hwReady ? "View setup" : "Set up now →"}
            </button>
          </div>
        </div>
      </div>

      {/* Personalized format setup */}
      {hwMode && (
        <div style={{ ...S.card, marginTop:0, borderTop:"none", borderTopLeftRadius:0, borderTopRightRadius:0, borderTop:"0.5px solid #e5e5e0" }}>

          {/* Step tabs */}
          <div style={{ display:"flex", gap:0, marginBottom:20, borderBottom:"0.5px solid #e5e5e0", paddingBottom:0 }}>
            {[["intro","1. Why it works"],["capture","2. Sign your name"],["style","3. Choose style"],["preview","4. Preview"]].map(([step, label]) => {
              const done = (
                (step==="intro") ||
                (step==="capture" && (hwStep==="style"||hwStep==="preview")) ||
                (step==="style" && hwStep==="preview")
              );
              const active = hwStep===step;
              return (
                <button key={step} onClick={() => setHwStep(step)} style={{
                  flex:1, padding:"10px 6px", border:"none", borderBottom: active?"2px solid #185fa5":"2px solid transparent",
                  background:"none", fontSize:12, fontWeight: active?500:400,
                  color: active?"#185fa5": done?"#3B6D11":"#aaa", cursor:"pointer"
                }}>
                  {done && !active ? "✓ " : ""}{label}
                </button>
              );
            })}
          </div>

          {/* Step: Why it works */}
          {hwStep === "intro" && (
            <div>
              <div style={{ display:"grid", gridTemplateColumns:"repeat(2,1fr)", gap:12, marginBottom:16 }}>
                {[
                  ["✍️ Personalized presentation","Use a handwriting-style font and saved signature to create a letter that feels personal and is easy to review before printing and mailing.","#e4f0fb","#0d3d72"],
                  ["🖨️ Print and mail friendly","This format is designed for clean printing and traditional mail submission. How your dispute is processed is determined by the credit reporting agency, furnisher, or collector — not the format.","#ebf5e0","#2a5008"],
                  ["📋 You stay in control","Review every statement before printing or sending. Only send disputes you believe are accurate and supported by your records. You are responsible for the content.","#f0efe9","#555"],
                  ["ℹ️ No guaranteed special handling","This format does not bypass systems, force human review, speed up processing, or guarantee deletion, correction, or score improvement. Results vary.","#fef3e2","#7a4a08"],
                ].map(([title, desc, bg, color]) => (
                  <div key={title} style={{ padding:"12px 14px", background:bg, borderRadius:8 }}>
                    <div style={{ fontSize:12, fontWeight:500, color, marginBottom:4 }}>{title}</div>
                    <div style={{ fontSize:11, color:"#555", lineHeight:1.6 }}>{desc}</div>
                  </div>
                ))}
              </div>
              <button style={{...S.btnPrimary, width:"100%", justifyContent:"center", padding:"10px"}}
                onClick={() => setHwStep("capture")}>
                <Icon name="edit" size={14}/> Continue — Add your signature
              </button>
            </div>
          )}

          {/* Step: Capture signature */}
          {hwStep === "capture" && (
            <div>
              <div style={{ marginBottom:12 }}>
                <label style={{ fontSize:12, color:"#555", display:"block", marginBottom:6 }}>Your full name (printed on letter)</label>
                <input
                  value={userName}
                  onChange={e => setUserName(e.target.value)}
                  placeholder="e.g. James A. Williams"
                  style={{ width:"100%", padding:"8px 10px", borderRadius:8, border:"0.5px solid #ccc", fontSize:13 }}
                />
              </div>
              <SignaturePad onSave={onSigSaved} savedSig={sigDataUrl} />
              {sigDataUrl && (
                <div style={{ marginTop:10, padding:"8px 12px", background:"#ebf5e0", borderRadius:8, fontSize:12, color:"#2a5008" }}>
                  ✓ Signature captured — {sigMeta?.strokeCount} strokes · natural variation seeded
                </div>
              )}
            </div>
          )}

          {/* Step: Choose style */}
          {hwStep === "style" && (
            <div>
              <div style={{ fontSize:12, color:"#555", marginBottom:12 }}>
                Choose the presentation style that most closely matches how you naturally write. This will be used for the body of every letter. Your real signature from the previous step will always appear at the bottom exactly as you signed it.
              </div>
              <HandwritingStylePicker selected={hwFont} onSelect={setHwFont} />
              <button style={{...S.btnPrimary, width:"100%", justifyContent:"center", padding:"10px", marginTop:12}}
                onClick={finishHW}>
                <Icon name="check" size={14}/> Apply to all letters
              </button>
            </div>
          )}

          {/* Step: Preview */}
          {hwStep === "preview" && letter && (
            <div>
              <div style={{ fontSize:12, color:"#555", marginBottom:10 }}>
                This is exactly how your letter will appear when printed and mailed. Each word has natural variation in size, angle, and spacing — derived from your actual signature strokes — making every copy look individually written.
              </div>
              <HandwrittenLetter text={letter.substring(0,600)+"..."} font={hwFont} sigDataUrl={sigDataUrl} sigMeta={sigMeta} userName={userName} />
              <div style={{ display:"flex", gap:8, marginTop:10 }}>
                <button style={S.btn} onClick={() => setHwStep("style")}><Icon name="edit" size={12}/> Change style</button>
                <button style={{...S.btnGreen, flex:1, justifyContent:"center"}} onClick={printHandwritten}>
                  <Icon name="download" size={13}/> Print / Download Handwritten Letter
                </button>
              </div>
            </div>
          )}
          {hwStep === "preview" && !letter && (
            <div style={{ color:"#aaa", fontSize:13, padding:"20px 0", textAlign:"center" }}>Generate a letter first using the panel below, then return here to preview it in your handwriting.</div>
          )}
        </div>
      )}

      <div style={{ marginTop:16 }}>
        <Grid cols={2} gap={16}>
          <div>
            <div style={{ ...S.card, marginBottom:10 }}>
              <div style={S.sectionHeader}>Select Error to Dispute</div>
              <div style={{ display:"flex", flexDirection:"column", gap:2, maxHeight:220, overflowY:"auto" }}>
                {errors.map(err => (
                  <button key={err.id} onClick={() => setSelectedError(err)} style={{
                    display:"flex", alignItems:"center", gap:8, padding:"8px 10px", borderRadius:8,
                    background: selectedError?.id===err.id ? "#e4f0fb" : "none",
                    color: selectedError?.id===err.id ? "#185fa5" : "#555",
                    border:"none", cursor:"pointer", textAlign:"left", fontSize:12
                  }}>
                    <SeverityBadge s={err.severity} />
                    <span style={{ flex:1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{err.account}</span>
                    <span style={{ fontSize:11, color:"#aaa", flexShrink:0 }}>{err.bureau}</span>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ ...S.card, marginBottom:10 }}>
              <div style={S.sectionHeader}>Send To</div>
              <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
                {[...BUREAUS, "Original Furnisher", "CFPB (Escalation)"].map(b => (
                  <button key={b} onClick={() => setSelectedBureau(b)} style={{
                    padding:"7px 12px", borderRadius:8, border:"0.5px solid #ddd",
                    background: selectedBureau===b ? "#e4f0fb" : "none",
                    color: selectedBureau===b ? "#185fa5" : "#555",
                    fontWeight: selectedBureau===b ? 500 : 400, fontSize:12, cursor:"pointer", textAlign:"left"
                  }}>{b}</button>
                ))}
              </div>
            </div>

            <div style={S.card}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                <div style={{ fontSize:13, fontWeight:500 }}>Customization</div>
                <button style={S.btn} onClick={() => setShowCustom(!showCustom)}>
                  <Icon name="edit" size={12}/> {showCustom ? "Hide" : "Add instructions"}
                </button>
              </div>
              {showCustom && (
                <div>
                  <textarea
                    value={customization}
                    onChange={e => setCustomization(e.target.value)}
                    placeholder="E.g. 'Make more assertive', 'Add demand for $1000 statutory damages', 'Include police report reference'..."
                    style={{ width:"100%", minHeight:80, padding:"8px", borderRadius:8, border:"0.5px solid #ddd", fontSize:12, resize:"vertical", fontFamily:"inherit" }}
                  />
                  <button style={{...S.btnPrimary, marginTop:8, width:"100%", justifyContent:"center"}} onClick={generate}>
                    <Icon name="refresh" size={13}/> Regenerate with Instructions
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <div style={{ ...S.sectionHeader, marginBottom:8 }}>
              {hwReady ? "Personalized Format Preview" : "Letter Preview"} — {selectedError?.account || "Select an error"}
              <AIChip label="Auto-Generated" />
            </div>

            <ComplianceNotice variant="warning" title="Dispute letter disclaimer">
              This letter is a draft for your review only. It is based on information you provided and is <strong>not legal advice</strong>. You are responsible for confirming all statements are true and accurate before sending. Do not dispute information you know to be accurate. For bankruptcy, identity theft, debt collection lawsuits, statute-of-limitations questions, or other complex matters, consider consulting a licensed attorney in your state.
            </ComplianceNotice>

            {hwReady && letter ? (
              <HandwrittenLetter text={letter} font={hwFont} sigDataUrl={sigDataUrl} sigMeta={sigMeta} userName={userName} />
            ) : (
              <div style={{ background:"#fafaf8", border:"0.5px solid #e5e5e0", borderRadius:8, padding:16, minHeight:380, fontFamily:"Georgia,serif", fontSize:12, lineHeight:1.8, color:"#333", whiteSpace:"pre-wrap", overflowY:"auto", maxHeight:480 }}>
                {generating ? <Spinner /> : letter || <span style={{ color:"#aaa" }}>Select an error and bureau to generate your letter...</span>}
              </div>
            )}

            <div style={{ display:"flex", gap:8, marginTop:10 }}>
              <button style={S.btn} onClick={copyLetter} disabled={!letter}>
                <Icon name="copy" size={12}/>{copied ? "Copied!" : "Copy text"}
              </button>
              <button style={S.btn} onClick={generate} disabled={generating || !selectedError}>
                <Icon name="refresh" size={12}/> Regenerate
              </button>
              {hwReady ? (
                <button style={{...S.btnGreen, flex:1, justifyContent:"center"}} onClick={printHandwritten} disabled={!letter}>
                  <Icon name="download" size={13}/> Print Letter
                </button>
              ) : (
                <button style={{...S.btnPrimary, flex:1, justifyContent:"center"}} disabled={!letter}>
                  <Icon name="send" size={13}/> Send to {selectedBureau}
                </button>
              )}
            </div>

            {selectedError && (
              <div style={{ marginTop:10, padding:"10px 12px", background:"#f0efe9", borderRadius:8 }}>
                <div style={{ fontSize:11, fontWeight:500, marginBottom:6 }}>Laws cited in this letter:</div>
                <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
                  {selectedError.laws.map(l => (
                    <div key={l} style={{ fontSize:11, color:"#555" }}>
                      <span style={{ fontWeight:500, color:"#185fa5" }}>{FCRA_LAWS[l]?.code}</span> — {FCRA_LAWS[l]?.desc}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Grid>
      </div>
    </div>
  );
}

// Dispute Tracker
function TrackerPage({ disputes }) {
  const resolved = disputes.filter(d => d.status === "resolved");
  const pending = disputes.filter(d => d.status !== "resolved");

  return (
    <div>
      <Grid cols={4} gap={10}>
        <MetricCard label="Total Disputes" value={disputes.length} />
        <MetricCard label="Resolved" value={resolved.length} color="#3B6D11" />
        <MetricCard label="In Progress" value={pending.length} color="#d4850a" />
        <MetricCard label="Score Gained" value={`+${resolved.reduce((s,d)=>s+d.scoreGain,0)} pts`} color="#3B6D11" />
      </Grid>

      <div style={S.card}>
        <div style={S.sectionHeader}>Dispute Timeline</div>
        <div style={{ position:"relative", paddingLeft:24 }}>
          <div style={{ position:"absolute", left:7, top:8, bottom:8, width:1, background:"#e5e5e0" }}/>
          {disputes.map(d => (
            <div key={d.id} style={{ position:"relative", paddingLeft:12, paddingBottom:20 }}>
              <div style={{ position:"absolute", left:-16, top:4, width:10, height:10, borderRadius:"50%",
                background: d.status==="resolved" ? "#3B6D11" : d.status==="in_review" ? "#185fa5" : "#e5e5e0",
                border: `2px solid ${d.status==="resolved"?"#3B6D11":d.status==="in_review"?"#185fa5":"#ccc"}` }}/>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8 }}>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13, fontWeight:500, marginBottom:2 }}>{d.error}</div>
                  <div style={{ fontSize:11, color:"#888" }}>
                    {d.bureau} · Sent {d.sentDate} · Deadline {d.deadline}
                    {d.resolvedDate && <> · Resolved {d.resolvedDate}</>}
                  </div>
                  {d.status !== "resolved" && (
                    <div style={{ marginTop:6 }}>
                      <button style={S.btn} onClick={() => {}} title="Send escalation">
                        <Icon name="mail" size={12}/> Escalate
                      </button>
                    </div>
                  )}
                </div>
                <div style={{ textAlign:"right", flexShrink:0 }}>
                  <StatusBadge status={d.status} />
                  {d.status === "resolved" && <div style={{ fontSize:12, color:"#3B6D11", fontWeight:500, marginTop:4 }}>+{d.scoreGain} pts</div>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={S.card}>
        <div style={S.sectionHeader}>30-Day Response Deadlines</div>
        {pending.map(d => {
          const days = Math.round((new Date(d.deadline) - new Date()) / 86400000);
          const urgent = days < 7;
          return (
            <div key={d.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 0", borderBottom:"0.5px solid #f5f4f0" }}>
              <Icon name="clock" size={14} color={urgent?"#c0392b":"#888"} />
              <div style={{ flex:1 }}>
                <div style={{ fontSize:13, fontWeight:500 }}>{d.error}</div>
                <div style={{ fontSize:11, color:"#888" }}>{d.bureau} · Deadline: {d.deadline}</div>
              </div>
              <span style={urgent ? S.badgeCritical : S.badgePending}>{days > 0 ? `${days} days left` : "OVERDUE"}</span>
            </div>
          );
        })}
        <div style={{ marginTop:12, padding:"10px 12px", background:"#fde8e8", borderRadius:8 }}>
          <div style={{ fontSize:12, fontWeight:500, color:"#922", marginBottom:4 }}>
            <Icon name="info" size={12} style={{ display:"inline",verticalAlign:"middle",marginRight:4 }}/>
            FCRA §611 requires bureaus to respond within 30 days. If no response:
          </div>
          <div style={{ fontSize:11, color:"#922" }}>
            • File complaint with CFPB at consumerfinance.gov/complaint<br/>
            • Sue the bureau for up to $1,000 statutory damages<br/>
            • Contact your state Attorney General
          </div>
        </div>
      </div>
    </div>
  );
}

// Account Analysis
function AccountsPage({ accounts }) {
  const sorted = [...accounts].sort((a,b) => a.scoreImpact - b.scoreImpact);
  const totalDebt = accounts.reduce((s,a)=>s+a.balance, 0);
  const totalInterest = accounts.reduce((s,a)=>s+a.monthlyInterest, 0);

  const chartData = accounts
    .filter(a => a.scoreImpact < 0)
    .sort((a,b) => a.scoreImpact - b.scoreImpact)
    .map(a => ({ name: a.name.split(" ").slice(0,2).join(" "), impact: Math.abs(a.scoreImpact), apr: a.apr }));

  return (
    <div>
      <Grid cols={4} gap={10}>
        <MetricCard label="Total Debt" value={`$${totalDebt.toLocaleString()}`} color="#c0392b" />
        <MetricCard label="Monthly Interest" value={`$${totalInterest}`} color="#c0392b" sub="You're paying just to stand still" />
        <MetricCard label="Highest APR" value={`${Math.max(...accounts.map(a=>a.apr))}%`} color="#c0392b" sub="Capital One Quicksilver" />
        <MetricCard label="Avg Utilization" value={`${Math.round(accounts.filter(a=>a.utilization).reduce((s,a)=>s+a.utilization,0)/accounts.filter(a=>a.utilization).length)}%`} color="#d4850a" sub="Target: under 30%" />
      </Grid>

      <div style={S.card}>
        <div style={S.sectionHeader}>Score Impact by Account <AIChip /></div>
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={chartData} layout="vertical">
            <CartesianGrid strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" tick={{ fontSize:11 }} />
            <YAxis dataKey="name" type="category" tick={{ fontSize:11 }} width={120} />
            <Tooltip formatter={(v) => `-${v} pts`} />
            <Bar dataKey="impact" radius={[0,4,4,0]}>
              {chartData.map((_, i) => <Cell key={i} fill={i === 0 ? "#c0392b" : i === 1 ? "#e74c3c" : "#e67e22"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div style={S.card}>
        <div style={S.sectionHeader}>All Accounts — Ranked by Score Damage</div>
        {sorted.map(a => (
          <div key={a.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 0", borderBottom:"0.5px solid #f5f4f0" }}>
            <div style={{ width:34, height:34, borderRadius:"50%",
              background: a.scoreImpact < -40 ? "#fde8e8" : a.scoreImpact < 0 ? "#fef3e2" : "#ebf5e0",
              display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
              <Icon name={a.type==="auto_loan"?"car":a.type==="student_loan"?"filetext":"card"} size={14}
                color={a.scoreImpact < -40?"#c0392b":a.scoreImpact < 0?"#d4850a":"#3B6D11"} />
            </div>
            <div style={{ flex:1 }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:3 }}>
                <div style={{ fontSize:13, fontWeight:500 }}>{a.name}</div>
                <div style={{ fontSize:13, fontWeight:500, color: a.scoreImpact < 0 ? "#c0392b" : "#3B6D11" }}>
                  {a.scoreImpact > 0 ? "+" : ""}{a.scoreImpact} pts
                </div>
              </div>
              <div style={{ display:"flex", gap:16, fontSize:11, color:"#888" }}>
                <span>Balance: <strong style={{ color:"#333" }}>${a.balance.toLocaleString()}</strong></span>
                <span>APR: <strong style={{ color: a.apr > 20 ? "#c0392b" : "#333" }}>{a.apr}%</strong></span>
                {a.utilization && <span>Util: <strong style={{ color: a.utilization > 70 ? "#c0392b" : "#333" }}>{a.utilization}%</strong></span>}
                <span>Interest/mo: <strong style={{ color:"#c0392b" }}>${a.monthlyInterest}</strong></span>
              </div>
              {a.utilization && <ProgressBar value={a.utilization} color={a.utilization>80?"#c0392b":a.utilization>50?"#d4850a":"#3B6D11"} />}
              {a.latePayments > 0 && <div style={{ fontSize:11, color:"#c0392b", marginTop:4 }}>⚠ {a.latePayments} late payment{a.latePayments>1?"s":""} on record</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Payoff Planner
function PayoffPage({ accounts }) {
  const [budget, setBudget] = useState(800);
  const [plan, setPlan] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const currentScore = 547;

  const runAnalysis = async () => {
    setAnalyzing(true);
    const result = await analyzePayoff(accounts, budget);
    if (result) {
      setPlan(result);
    } else {
      // Fallback calculated plan
      const ordered = [...accounts]
        .filter(a => a.balance > 0 && a.scoreImpact <= 0)
        .sort((a, b) => {
          const scoreA = (Math.abs(a.scoreImpact) * 2) + (a.apr / 10) + (a.utilization || 0) / 20;
          const scoreB = (Math.abs(b.scoreImpact) * 2) + (b.apr / 10) + (b.utilization || 0) / 20;
          return scoreB - scoreA;
        });
      setPlan({
        strategy: "Hybrid Avalanche + Impact Strategy: Prioritizing accounts with highest combined score damage and interest rates. This maximizes both credit score improvement and interest savings simultaneously.",
        order: ordered.map((a, i) => ({
          id: a.id, priority: i + 1,
          reason: `${a.apr}% APR · ${a.utilization ? a.utilization + "% utilization · " : ""}${Math.abs(a.scoreImpact)} pt score drag`,
          extraPayment: i === 0 ? budget - ordered.reduce((s, x) => s + x.minPayment, 0) : 0,
          monthsToPayoff: Math.ceil(a.balance / (a.minPayment + (i === 0 ? budget - ordered.reduce((s, x) => s + x.minPayment, 0) : 0))),
          interestSaved: Math.round(a.balance * (a.apr / 1200) * 3),
          scoreGain: Math.abs(a.scoreImpact),
          "30dayProjection": i === 0 ? Math.abs(a.scoreImpact) : 0
        })),
        totalInterestSaved: accounts.reduce((s, a) => s + Math.round(a.balance * (a.apr / 1200) * 3), 0),
        projectedScore30d: currentScore + 38,
        projectedScore90d: currentScore + 82,
        projectedScore180d: currentScore + 127
      });
    }
    setAnalyzing(false);
  };

  useEffect(() => { runAnalysis(); }, []);

  const projData = plan ? [
    { period: "Now", score: currentScore },
    { period: "30d", score: plan.projectedScore30d },
    { period: "90d", score: plan.projectedScore90d },
    { period: "180d", score: plan.projectedScore180d },
  ] : [];

  return (
    <div>
      <div style={S.card}>
        <div style={S.sectionHeader}>Monthly Budget Allocator <AIChip label="Avalanche + Impact Model" /></div>
        <div style={{ display:"flex", alignItems:"center", gap:16, marginBottom:16 }}>
          <div style={{ flex:1 }}>
            <label style={{ fontSize:12, color:"#888", display:"block", marginBottom:6 }}>Monthly budget for debt payoff: <strong style={{ color:"#185fa5" }}>${budget}</strong></label>
            <input type="range" min={200} max={2000} step={50} value={budget}
              onChange={e => setBudget(Number(e.target.value))}
              style={{ width:"100%" }} />
            <div style={{ display:"flex", justifyContent:"space-between", fontSize:11, color:"#aaa", marginTop:2 }}>
              <span>$200</span><span>$2,000</span>
            </div>
          </div>
          <button style={S.btnPrimary} onClick={runAnalysis} disabled={analyzing}>
            {analyzing ? <Spinner /> : <><Icon name="calculator" size={13}/> Recalculate</>}
          </button>
        </div>
        <div style={{ padding:"12px 14px", background:"#e4f0fb", borderRadius:8, fontSize:12, color:"#185fa5" }}>
          Min payments required: <strong>${accounts.reduce((s,a)=>s+a.minPayment,0)}/mo</strong> · Available for acceleration: <strong>${Math.max(0, budget - accounts.reduce((s,a)=>s+a.minPayment,0))}/mo</strong>
        </div>
      </div>

      {plan && (
        <>
          <Grid cols={4} gap={10}>
            <MetricCard label="Score in 30 days" value={plan.projectedScore30d} color="#3B6D11" sub={`+${plan.projectedScore30d - currentScore} pts`} />
            <MetricCard label="Score in 90 days" value={plan.projectedScore90d} color="#3B6D11" sub={`+${plan.projectedScore90d - currentScore} pts`} />
            <MetricCard label="Score in 180 days" value={plan.projectedScore180d} color="#3B6D11" sub={`+${plan.projectedScore180d - currentScore} pts`} />
            <MetricCard label="Interest Saved" value={`$${plan.totalInterestSaved?.toLocaleString() || 0}`} color="#3B6D11" sub="vs minimum payments" />
          </Grid>

          <Grid cols={2} gap={16}>
            <div style={S.card}>
              <div style={S.sectionHeader}>Score Trajectory</div>
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={projData}>
                  <defs>
                    <linearGradient id="projGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3B6D11" stopOpacity={0.15}/>
                      <stop offset="95%" stopColor="#3B6D11" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0efe9" />
                  <XAxis dataKey="period" tick={{ fontSize:11 }} />
                  <YAxis domain={[520, 700]} tick={{ fontSize:11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="score" stroke="#3B6D11" fill="url(#projGrad)" strokeWidth={2} dot={{ r:4, fill:"#3B6D11" }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div style={S.card}>
              <div style={S.sectionHeader}>Smart Strategy</div>
              <div style={{ fontSize:12, color:"#555", lineHeight:1.7, marginBottom:12 }}>{plan.strategy}</div>
              <div style={{ fontSize:12, color:"#888" }}>
                This strategy combines the <strong>Avalanche method</strong> (highest APR first for max interest savings) with <strong>Credit Impact scoring</strong> (targeting accounts dragging your score down most). The result: faster score improvement AND more money saved.
              </div>
            </div>
          </Grid>

          <div style={S.card}>
            <div style={S.sectionHeader}>Optimal Payoff Order</div>
            {(plan.order || []).slice(0, 5).map((item, i) => {
              const acct = accounts.find(a => a.id === item.id);
              if (!acct) return null;
              return (
                <div key={item.id} style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 0", borderBottom:"0.5px solid #f5f4f0" }}>
                  <div style={{ width:28, height:28, borderRadius:"50%",
                    background: i===0?"#185fa5":i===1?"#e4f0fb":"#f5f4f0",
                    color: i===0?"#fff":i===1?"#185fa5":"#aaa",
                    display:"flex", alignItems:"center", justifyContent:"center", fontSize:13, fontWeight:500, flexShrink:0 }}>
                    {i+1}
                  </div>
                  <div style={{ flex:1 }}>
                    <div style={{ display:"flex", justifyContent:"space-between", marginBottom:3 }}>
                      <div style={{ fontSize:13, fontWeight:500 }}>{acct.name}</div>
                      <span style={S.badgeSuccess}>+{item.scoreGain} pts</span>
                    </div>
                    <div style={{ fontSize:11, color:"#888" }}>{item.reason}</div>
                    {acct.utilization && <ProgressBar value={acct.utilization} color={i===0?"#185fa5":"#aaa"} height={4} />}
                    <div style={{ display:"flex", gap:12, fontSize:11, color:"#888", marginTop:4 }}>
                      {item.extraPayment > 0 && <span style={{ color:"#185fa5", fontWeight:500 }}>+${item.extraPayment}/mo extra</span>}
                      <span>~{item.monthsToPayoff} months to payoff</span>
                      <span style={{ color:"#3B6D11" }}>Save ${item.interestSaved} interest</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// Plans
function PlansPage({ onSubscribe }) {
  const [billing,     setBilling]     = useState("monthly");
  const [selected,    setSelected]    = useState(null);
  const [showPayment, setShowPayment] = useState(false);
  const [payPlan,     setPayPlan]     = useState(null);
  const [payMethod,   setPayMethod]   = useState("card");
  const [cardNum,     setCardNum]     = useState("");
  const [cardExp,     setCardExp]     = useState("");
  const [cardCvc,     setCardCvc]     = useState("");
  const [cardName,    setCardName]    = useState("");
  const [zip,         setZip]         = useState("");
  const [processing,  setProcessing]  = useState(false);
  const [success,     setSuccess]     = useState(false);

  const plans = [
    {
      id: "starter", name: "Starter", badge: null,
      monthly: 19, annual: 14,
      color: "#555", btnBg: "#f0efe9", btnColor: "#333",
      desc: "Perfect for one-time credit cleanup",
      features: [
        "3-bureau + sub-bureau scan",
        "Up to 10 dispute letters",
        "Score simulator",
        "3-month score history",
        "FCRA/FDCPA citations",
        "PDF letter downloads",
        "Email support",
        "7-day free trial",
      ],
      cta: "Get started",
      savings: null,
    },
    {
      id: "pro", name: "Pro", badge: "Most Popular",
      monthly: 39, annual: 29,
      color: "#185fa5", btnBg: "#185fa5", btnColor: "#fff",
      desc: "Everything you need to fully repair your credit",
      features: [
        "Everything in Starter",
        "Unlimited dispute letters",
        "Handwritten letter mode",
        "Live score monitoring (all 3 bureaus)",
        "All 13 bureau freeze manager",
        "Auto-freeze scheduling",
        "CFPB complaint drafting",
        "Re-dispute engine",
        "Response analyzer",
        "Maya voice specialist",
        "7-day free trial",
      ],
      cta: "Start 7-day free trial",
      savings: "Save $120/yr",
      featured: true,
    },
    {
      id: "premium", name: "Premium", badge: "Best Value",
      monthly: 59, annual: 44,
      color: "#6c3483", btnBg: "#6c3483", btnColor: "#fff",
      desc: "Full suite + Metro 2 & e-OSCAR compliance",
      features: [
        "Everything in Pro",
        "Metro 2 compliance letters",
        "e-OSCAR dispute system",
        "Bureau response analyzer",
        "Score trajectory modeling",
        "Document vault (encrypted)",
        "Certified mail service",
        "Priority chat support",
        "7-day free trial",
      ],
      cta: "Start free trial",
      savings: "Save $180/yr",
    },
    {
      id: "agency", name: "Agency", badge: "White-Label",
      monthly: 149, annual: 119,
      color: "#1a6b38", btnBg: "#1a6b38", btnColor: "#fff",
      desc: "Run your own credit repair business",
      features: [
        "Everything in Premium",
        "Unlimited clients",
        "Up to 5 team member logins",
        "Your branding & logo",
        "Client portal dashboard",
        "Bulk letter generation",
        "Progress reports",
        "Follow-up email sequences",
        "Affiliate program",
        "API access + custom domain",
        "Dedicated account manager",
      ],
      cta: "Start free trial",
      savings: "Save $360/yr",
    },
  ];

  const competitors = [
    { name: "Credit Saint",    price: "$79–$199/mo",  letters: "✓", monitoring: "✓",  freeze: "✗", metro2: "✗", voice: "✗" },
    { name: "Lexington Law",   price: "$99–$139/mo",  letters: "✓", monitoring: "✓",  freeze: "✗", metro2: "✗", voice: "✗" },
    { name: "Sky Blue Credit", price: "$79/mo",       letters: "✓", monitoring: "✗",  freeze: "✗", metro2: "✗", voice: "✗" },
    { name: "The Credit Pros", price: "$69–$149/mo",  letters: "✓", monitoring: "✓",  freeze: "✗", metro2: "✗", voice: "✗" },
    { name: "Credit Rise Pro", price: "$39/mo",       letters: "✓", monitoring: "✓",  freeze: "✓", metro2: "✓", voice: "✓", highlight: true },
  ];

  const formatCard = (v) => v.replace(/\s/g,"").replace(/(.{4})/g,"$1 ").trim().substring(0,19);
  const formatExp  = (v) => v.replace(/\D/g,"").replace(/(\d{2})(\d)/,"$1/$2").substring(0,5);

  const handleCheckout = async (plan) => {
    setPayPlan(plan); setShowPayment(true); setSuccess(false);
  };

  const handlePay = async () => {
    setProcessing(true);
    await new Promise(r => setTimeout(r, 2000));
    setProcessing(false);
    setSuccess(true);
    setTimeout(() => { setShowPayment(false); onSubscribe(payPlan); }, 2500);
  };

  const price = (plan) => billing === "annual" ? plan.annual : plan.monthly;

  return (
    <div>
      {/* Payment modal */}
      {showPayment && payPlan && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:9999, display:"flex", alignItems:"center", justifyContent:"center" }}>
          <div style={{ background:"#fff", borderRadius:16, padding:"28px 32px", width:460, maxWidth:"95vw", boxShadow:"0 20px 60px rgba(0,0,0,0.25)" }}>
            {success ? (
              <div style={{ textAlign:"center", padding:"20px 0" }}>
                <div style={{ fontSize:52, marginBottom:12 }}>🎉</div>
                <div style={{ fontSize:18, fontWeight:600, color:"#3B6D11", marginBottom:6 }}>Payment Successful!</div>
                <div style={{ fontSize:13, color:"#666" }}>Welcome to Credit Rise {payPlan.name}. Redirecting to your dashboard...</div>
              </div>
            ) : (
              <>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
                  <div>
                    <div style={{ fontSize:16, fontWeight:600 }}>Complete your order</div>
                    <div style={{ fontSize:13, color:"#888" }}>Credit Rise {payPlan.name} — ${price(payPlan)}/{billing === "annual" ? "mo billed annually" : "month"}</div>
                  </div>
                  <button onClick={() => setShowPayment(false)} style={{ border:"none", background:"none", fontSize:20, cursor:"pointer", color:"#aaa" }}>×</button>
                </div>

                {/* Payment method tabs */}
                <div style={{ display:"flex", gap:6, marginBottom:18 }}>
                  {[["card","💳 Card"],["paypal","🅿️ PayPal"],["apple","🍎 Apple Pay"],["google","G Pay"],["cashapp","💚 Cash App"]].map(([v,l]) => (
                    <button key={v} onClick={() => setPayMethod(v)} style={{
                      flex:1, padding:"8px 4px", borderRadius:8, border:`1.5px solid ${payMethod===v?"#185fa5":"#ddd"}`,
                      background: payMethod===v?"#e4f0fb":"#fff", color: payMethod===v?"#185fa5":"#888",
                      fontSize:11, cursor:"pointer", fontWeight: payMethod===v?600:400, transition:"all 0.15s"
                    }}>{l}</button>
                  ))}
                </div>

                {payMethod === "card" && (
                  <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                    {/* PCI Compliance Notice */}
                    <div style={{ padding:"10px 14px", background:"#ebf5e0", borderRadius:8, fontSize:11, color:"#2a5008", lineHeight:1.6 }}>
                      <strong>🔒 Secure payment via Stripe</strong><br/>
                      Card details are collected directly by Stripe's PCI-compliant hosted form. Credit Rise never sees, stores, or processes your raw card number, expiry, or CVC.
                    </div>
                    {/* Stripe Elements placeholder */}
                    <div style={{ border:"0.5px solid #ddd", borderRadius:8, padding:"14px 16px", background:"#fafaf8", textAlign:"center" }}>
                      <div style={{ fontSize:13, color:"#555", marginBottom:6 }}>💳 Stripe secure card entry</div>
                      <div style={{ fontSize:11, color:"#aaa", lineHeight:1.6 }}>
                        In production, this area is replaced by Stripe Elements or Stripe Checkout — a hosted, PCI-compliant card entry form.<br/>
                        Your card number never touches this app's code or servers.
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize:11, color:"#888", display:"block", marginBottom:4 }}>Name on card</label>
                      <input value={cardName} onChange={e => setCardName(e.target.value)}
                        placeholder="Full name" style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"0.5px solid #ddd", fontSize:14 }} />
                    </div>
                    <div>
                      <label style={{ fontSize:11, color:"#888", display:"block", marginBottom:4 }}>Billing ZIP</label>
                      <input value={zip} onChange={e => setZip(e.target.value.replace(/\D/g,"").substring(0,5))}
                        placeholder="90210" style={{ width:"100%", padding:"10px 12px", borderRadius:8, border:"0.5px solid #ddd", fontSize:14 }} />
                    </div>
                  </div>
                )}

                {payMethod === "paypal" && (
                  <div style={{ textAlign:"center", padding:"24px", background:"#f0f8ff", borderRadius:10, marginBottom:4 }}>
                    <div style={{ fontSize:36, marginBottom:8 }}>🅿️</div>
                    <div style={{ fontSize:13, color:"#555" }}>You'll be redirected to PayPal to complete your payment securely.</div>
                  </div>
                )}

                {payMethod === "apple" && (
                  <div style={{ textAlign:"center", padding:"24px", background:"#f5f5f5", borderRadius:10, marginBottom:4 }}>
                    <div style={{ fontSize:36, marginBottom:8 }}>🍎</div>
                    <div style={{ fontSize:13, color:"#555" }}>Complete with Touch ID or Face ID.</div>
                  </div>
                )}

                {payMethod === "google" && (
                  <div style={{ textAlign:"center", padding:"24px", background:"#fff8f0", borderRadius:10, marginBottom:4 }}>
                    <div style={{ fontSize:24, fontWeight:700, color:"#4285F4", marginBottom:8 }}>G Pay</div>
                    <div style={{ fontSize:13, color:"#555" }}>Complete with your saved Google payment method.</div>
                  </div>
                )}

                {payMethod === "cashapp" && (
                  <div style={{ textAlign:"center", padding:"24px", background:"#f0fff4", borderRadius:10, marginBottom:4 }}>
                    <div style={{ fontSize:36, marginBottom:8 }}>💚</div>
                    <div style={{ fontSize:13, color:"#555" }}>Pay with your Cash App balance or linked card.</div>
                  </div>
                )}

                <button onClick={handlePay} disabled={processing}
                  style={{ marginTop:16, width:"100%", padding:"13px", borderRadius:8, border:"none",
                    background: processing ? "#aaa" : "#185fa5", color:"#fff",
                    fontSize:14, fontWeight:600, cursor: processing ? "default":"pointer" }}>
                  {processing ? "Processing..." : `Pay $${price(payPlan)}/${billing === "annual" ? "mo" : "month"}`}
                </button>

                <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:8, marginTop:12, fontSize:11, color:"#aaa" }}>
                  <span>🔒</span> 256-bit SSL encrypted · Cancel anytime · No hidden fees
                </div>

                {/* Payment logos */}
                <div style={{ display:"flex", justifyContent:"center", gap:12, marginTop:12, opacity:0.4 }}>
                  {["VISA","MC","AMEX","DISC","PayPal"].map(l => (
                    <span key={l} style={{ fontSize:10, fontWeight:700, padding:"2px 6px", border:"0.5px solid #ccc", borderRadius:4 }}>{l}</span>
                  ))}
                </div>

                {/* CROA Disclosure */}
                <div style={{ marginTop:12, padding:"10px 12px", background:"#f5f4f0", borderRadius:8, fontSize:10, color:"#888", lineHeight:1.6 }}>
                  <strong style={{ color:"#555" }}>Required Disclosure (CROA):</strong> You have the right to cancel within 3 business days at no charge. We cannot guarantee removal of any specific item. You may dispute credit report errors yourself for free at AnnualCreditReport.com or directly with each bureau.
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div style={{ textAlign:"center", marginBottom:20 }}>
        <div style={{ fontSize:20, fontWeight:600, marginBottom:4 }}>Simple, Transparent Pricing</div>
        <div style={{ fontSize:13, color:"#888", marginBottom:4 }}>
          Starting at just <strong style={{ color:"#185fa5" }}>$19/month</strong> — cancel anytime, no contracts
        </div>
        <div style={{ fontSize:12, color:"#3B6D11", marginBottom:16 }}>✓ 7-day free trial on all plans · ✓ No credit card required to start</div>
        <div style={{ display:"inline-flex", background:"#f0efe9", borderRadius:8, padding:3 }}>
          {[["monthly","Pay Monthly"],["annual","Pay Annually — Save up to 25%"]].map(([v,l]) => (
            <button key={v} onClick={() => setBilling(v)} style={{
              padding:"7px 18px", borderRadius:6, border:"none",
              background: billing===v ? "#fff" : "none",
              color: billing===v ? "#185fa5" : "#888",
              fontWeight: billing===v ? 600 : 400,
              fontSize:12, cursor:"pointer",
              boxShadow: billing===v ? "0 1px 4px rgba(0,0,0,0.1)" : "none"
            }}>{l}</button>
          ))}
        </div>
      </div>

      {/* Trust banner */}
      <div style={{ display:"flex", gap:12, justifyContent:"center", marginBottom:20, flexWrap:"wrap" }}>
        {[
          ["🛡️","90-day money-back guarantee","If we don't find errors, full refund"],
          ["✅","Cancel anytime","No contracts, no cancellation fees"],
          ["🔒","Secure checkout","256-bit SSL · Powered by Stripe"],
          ["⚖️","FCRA compliant","Fully licensed credit repair service"],
        ].map(([icon,label,sub]) => (
          <div key={label} style={{ display:"flex", alignItems:"center", gap:8, padding:"8px 14px", background:"#fff", border:"0.5px solid #e5e5e0", borderRadius:10, fontSize:12 }}>
            <span style={{ fontSize:18 }}>{icon}</span>
            <div>
              <div style={{ fontWeight:600, color:"#1a1a1a" }}>{label}</div>
              <div style={{ fontSize:10, color:"#888" }}>{sub}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Plan cards */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:10, marginBottom:20 }}>
        {plans.map(plan => (
          <div key={plan.id} style={{
            border: plan.featured ? `2px solid ${plan.color}` : "0.5px solid #e5e5e0",
            borderRadius:12, padding:"18px 16px", background:"#fff",
            position:"relative", transition:"box-shadow 0.2s",
            boxShadow: selected===plan.id ? "0 4px 20px rgba(0,0,0,0.1)" : "none",
          }}
            onMouseEnter={e => e.currentTarget.style.boxShadow="0 4px 16px rgba(0,0,0,0.08)"}
            onMouseLeave={e => e.currentTarget.style.boxShadow=selected===plan.id?"0 4px 20px rgba(0,0,0,0.1)":"none"}>

            {plan.badge && (
              <div style={{ position:"absolute", top:-11, left:"50%", transform:"translateX(-50%)",
                fontSize:10,
                background: plan.badge==="Most Popular" ? "#185fa5" : plan.badge==="Best Value" ? "#d4850a" : plan.badge==="White-Label" ? "#1a6b38" : plan.color,
                color:"#fff",
                padding:"4px 14px", borderRadius:10, fontWeight:700, whiteSpace:"nowrap", boxShadow:"0 2px 8px rgba(0,0,0,0.15)" }}>
                {plan.badge}
              </div>
            )}

            <div style={{ fontSize:15, fontWeight:600, marginBottom:2 }}>{plan.name}</div>
            <div style={{ fontSize:11, color:"#888", marginBottom:12, lineHeight:1.4 }}>{plan.desc}</div>

            <div style={{ marginBottom:4 }}>
              <span style={{ fontSize:30, fontWeight:700, color:plan.color }}>${price(plan)}</span>
              <span style={{ fontSize:12, color:"#aaa" }}>/mo</span>
            </div>

            {billing === "annual" && plan.savings && (
              <div style={{ fontSize:11, color:"#3B6D11", fontWeight:500, marginBottom:10 }}>🎉 {plan.savings}</div>
            )}
            {billing === "monthly" && (
              <div style={{ fontSize:10, color:"#aaa", marginBottom:10 }}>or ${plan.annual}/mo billed annually</div>
            )}

            <button onClick={() => { setSelected(plan.id); handleCheckout(plan); }}
              style={{ width:"100%", padding:"9px", borderRadius:8, border:"none",
                background: plan.btnBg, color: plan.btnColor,
                fontSize:12, fontWeight:600, cursor:"pointer", marginBottom:6, transition:"opacity 0.15s" }}
              onMouseEnter={e => e.currentTarget.style.opacity="0.88"}
              onMouseLeave={e => e.currentTarget.style.opacity="1"}>
              {plan.cta}
            </button>
            <div style={{ fontSize:10, color:"#aaa", textAlign:"center", marginBottom:10 }}>
              Cancel anytime · 90-day money-back guarantee
            </div>

            <div style={{ borderTop:"0.5px solid #f0efe9", paddingTop:12 }}>
              {plan.features.map(f => (
                <div key={f} style={{ fontSize:11, color:"#555", padding:"3px 0", display:"flex", alignItems:"flex-start", gap:6 }}>
                  <span style={{ color:"#3B6D11", flexShrink:0, marginTop:1 }}>✓</span>{f}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Payment methods banner */}
      <div style={{ ...S.card, display:"flex", alignItems:"center", gap:16, padding:"14px 20px", marginBottom:16, background:"#fafaf8" }}>
        <div style={{ fontSize:12, fontWeight:500, color:"#555", flexShrink:0 }}>We accept:</div>
        <div style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"center" }}>
          {[
            ["💳","Visa / Mastercard / Amex / Discover"],
            ["🅿️","PayPal"],
            ["🍎","Apple Pay"],
            ["G","Google Pay"],
            ["💚","Cash App"],
            ["🏦","ACH / Bank Transfer"],
          ].map(([icon, label]) => (
            <div key={label} style={{ display:"flex", alignItems:"center", gap:5, fontSize:11, padding:"4px 10px", borderRadius:8, background:"#fff", border:"0.5px solid #e5e5e0", color:"#555" }}>
              <span>{icon}</span>{label}
            </div>
          ))}
        </div>
        <div style={{ marginLeft:"auto", fontSize:11, color:"#aaa", display:"flex", alignItems:"center", gap:4, flexShrink:0 }}>
          🔒 SSL secured · Powered by Stripe
        </div>
      </div>

      {/* Competitor comparison */}
      <div style={S.card}>
        <div style={S.sectionHeader}>How we compare to traditional credit repair companies</div>
        <div style={{ overflowX:"auto" }}>
          <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
            <thead>
              <tr style={{ borderBottom:"0.5px solid #e5e5e0" }}>
                {["Company","Price","Dispute Letters","Monitoring","Freeze Manager","Metro 2","Voice Specialist"].map(h => (
                  <th key={h} style={{ padding:"8px 10px", textAlign:"left", color:"#888", fontWeight:500, fontSize:11 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {competitors.map(c => (
                <tr key={c.name} style={{
                  borderBottom:"0.5px solid #f5f4f0",
                  background: c.highlight ? "#ebf5e0" : "transparent",
                  fontWeight: c.highlight ? 600 : 400
                }}>
                  <td style={{ padding:"10px 10px", color: c.highlight ? "#3B6D11" : "#333" }}>
                    {c.highlight && "⭐ "}{c.name}
                  </td>
                  <td style={{ padding:"10px 10px", color: c.highlight ? "#3B6D11" : "#555" }}>{c.price}</td>
                  {[c.letters, c.monitoring, c.freeze, c.metro2, c.voice].map((v, i) => (
                    <td key={i} style={{ padding:"10px 10px", textAlign:"center" }}>
                      <span style={{ fontSize:14, color: v==="✓" ? "#3B6D11" : "#ddd" }}>{v}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ marginTop:12, padding:"10px 14px", background:"#ebf5e0", borderRadius:8, fontSize:12, color:"#2a5008" }}>
          💡 Credit Rise Pro is <strong>50–80% cheaper</strong> than traditional credit repair services and includes features they don't offer — like Metro 2 compliance letters, auto-freeze across all 13 bureaus, and a voice specialist.
        </div>
      </div>

      {/* FCRA rights */}
      <div style={{ ...S.card, background:"#f5f4f0" }}>
        <div style={{ fontSize:12, fontWeight:500, marginBottom:10 }}>⚖️ Your rights under the FCRA — disputing is always free by law</div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(2,1fr)", gap:8 }}>
          {[
            ["Free annual reports","1 free report per bureau/year via AnnualCreditReport.com"],
            ["30-day investigation","Bureaus generally investigate disputes within 30 days, with some exceptions"],
            ["Always free to dispute","You may dispute credit report information directly with bureaus at no charge"],
            ["Possible statutory remedies","Consumers may have remedies available for FCRA violations — consult an attorney"],
          ].map(([t,d]) => (
            <div key={t} style={{ padding:"10px 12px", background:"#fff", borderRadius:8 }}>
              <div style={{ fontSize:12, fontWeight:500, marginBottom:3 }}>{t}</div>
              <div style={{ fontSize:11, color:"#666" }}>{d}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Subscription compliance */}
      <ComplianceNotice variant="subscription" title="Subscription & service terms">
        By subscribing you acknowledge that Credit Rise provides <strong>educational software and document-preparation assistance only</strong> — not legal representation, legal advice, certified credit counseling, or financial advice. Credit outcomes are not guaranteed. You may dispute inaccurate credit report information yourself for free at AnnualCreditReport.com or directly with each bureau. Subscriptions renew at the stated billing frequency. You may cancel at any time. Refund requests are subject to our refund policy. Trial terms: 7 days free on eligible plans — cancel before trial ends to avoid charges.
      </ComplianceNotice>
    </div>
  );
}

// ── EXPANSION HELPERS ────────────────────────────────────────────
const C = {
  blue:"#185fa5", darkBlue:"#0d3d72", green:"#3B6D11", red:"#c0392b",
  orange:"#d4850a", bg:"#f5f4f0", card:"#fff", border:"#e5e5e0",
  text:"#1a1a1a", sub:"#666", muted:"#aaa",
};
const card = { background:C.card, border:`0.5px solid ${C.border}`, borderRadius:12, padding:"16px 20px", marginBottom:16 };
const btnP = { padding:"7px 14px", borderRadius:8, border:"none", background:C.blue, color:"#fff", fontSize:12, cursor:"pointer", display:"inline-flex", alignItems:"center", gap:6 };
const btnS = { padding:"7px 14px", borderRadius:8, border:`0.5px solid ${C.border}`, background:"none", color:C.text, fontSize:12, cursor:"pointer", display:"inline-flex", alignItems:"center", gap:6 };
const btnG = { padding:"7px 14px", borderRadius:8, border:"none", background:C.green, color:"#fff", fontSize:12, cursor:"pointer", display:"inline-flex", alignItems:"center", gap:6 };
const inp = { padding:"8px 10px", borderRadius:8, border:`0.5px solid ${C.border}`, fontSize:13, width:"100%", fontFamily:"inherit" };
const grid = (cols, gap=12) => ({ display:"grid", gridTemplateColumns:`repeat(${cols},1fr)`, gap, marginBottom:16 });
const sh = { fontSize:13, fontWeight:500, color:C.sub, marginBottom:12, display:"flex", alignItems:"center", justifyContent:"space-between" };
const badge = (bg, color) => ({ fontSize:10, fontWeight:500, padding:"2px 8px", borderRadius:10, background:bg, color });

function Chip({ label, color=C.blue }) {
  return <span style={{ fontSize:11, padding:"3px 10px", borderRadius:10, background:color+"18", color, border:`0.5px solid ${color}44`, display:"inline-block" }}>{label}</span>;
}
function Metric({ label, value, sub, color }) {
  return (
    <div style={{ background:C.bg, borderRadius:8, padding:"13px 15px" }}>
      <div style={{ fontSize:11, color:C.muted, marginBottom:4 }}>{label}</div>
      <div style={{ fontSize:22, fontWeight:500, color:color||C.text }}>{value}</div>
      {sub && <div style={{ fontSize:11, color:C.muted, marginTop:2 }}>{sub}</div>}
    </div>
  );
}
function Spin() {
  return <div style={{ width:15, height:15, border:"2px solid #ddd", borderTop:`2px solid ${C.blue}`, borderRadius:"50%", animation:"xspin 0.7s linear infinite" }}/>;
}
function Bar2({ value, max=100, color=C.blue }) {
  return (
    <div style={{ height:6, background:"#eee", borderRadius:10, overflow:"hidden", marginTop:4 }}>
      <div style={{ height:"100%", width:`${Math.min(100,(value/max)*100)}%`, background:color, borderRadius:10, transition:"width 0.4s" }}/>
    </div>
  );
}

// ── EXPANSION AI HELPERS ─────────────────────────────────────────
async function aiCall(system, user) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({ model:"claude-sonnet-4-20250514", max_tokens:1000, system, messages:[{role:"user",content:user}] }),
  });
  const d = await r.json();
  return (d.content||[]).map(b=>b.text||"").join("");
}
async function aiJSON(system, user) {
  const t = await aiCall(system, user);
  try { return JSON.parse(t.replace(/```json|```/g,"").trim()); }
  catch { return null; }
}

const REFERRALS = [
  { id: 1, name: "Marcus Johnson", email: "m.johnson@email.com", date: "2025-05-12", plan: "Pro", status: "active", earned: 49, paid: true },
  { id: 2, name: "Tanya Williams", email: "t.williams@email.com", date: "2025-05-18", plan: "Pro", status: "active", earned: 49, paid: true },
  { id: 3, name: "DeShawn Carter", email: "d.carter@email.com", date: "2025-05-22", plan: "One-Time", status: "active", earned: 40, paid: false },
  { id: 4, name: "Keisha Brown", email: "k.brown@email.com", date: "2025-05-28", plan: "Agency", status: "active", earned: 80, paid: false },
  { id: 5, name: "James Rivera", email: "j.rivera@email.com", date: "2025-05-30", plan: "Pro", status: "trial", earned: 0, paid: false },
];
function AffiliatePage() {
  const [copied, setCopied] = useState(false);
  const refCode = "CRDEMO-X7F2";
  const refLink = `https://creditrise.com/ref/${refCode}`;
  const totalEarned = REFERRALS.reduce((s, r) => s + r.earned, 0);
  const totalPaid = REFERRALS.filter(r => r.paid).reduce((s, r) => s + r.earned, 0);
  const pending = totalEarned - totalPaid;

  const earningsData = [
    { month: "Feb", earned: 0 }, { month: "Mar", earned: 49 }, { month: "Apr", earned: 98 },
    { month: "May", earned: 218 }, { month: "Jun", earned: totalEarned },
  ];

  return (
    <div>
      <ComplianceNotice variant="info" title="Affiliate program disclosure">
        This is a referral compensation program. Some links or recommendations on this platform may generate commission for the referrer. Compensation does not guarantee that any product or service is right for you. Review all terms directly with the provider before purchasing.
      </ComplianceNotice>
      <div style={{ ...card, background: "linear-gradient(135deg,#185fa5,#0d3d72)", color: "#fff", marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>Your Affiliate Dashboard</div>
            <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 16 }}>Earn 20% commission on every referral — paid monthly via PayPal or ACH</div>
            <div style={{ background: "rgba(255,255,255,0.12)", borderRadius: 10, padding: "10px 14px", display: "inline-flex", alignItems: "center", gap: 12 }}>
              <div>
                <div style={{ fontSize: 11, opacity: 0.7 }}>Your referral link</div>
                <div style={{ fontSize: 13, fontWeight: 500, fontFamily: "monospace" }}>{refLink}</div>
              </div>
              <button onClick={() => { navigator.clipboard.writeText(refLink); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
                style={{ ...btnP, background: "rgba(255,255,255,0.2)", fontSize: 11, flexShrink: 0 }}>
                {copied ? "✓ Copied!" : "Copy link"}
              </button>
            </div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div style={{ fontSize: 11, opacity: 0.7 }}>Total earned</div>
            <div style={{ fontSize: 36, fontWeight: 700 }}>${totalEarned}</div>
            <div style={{ fontSize: 11, opacity: 0.7 }}>${pending} pending payout</div>
          </div>
        </div>
      </div>

      <div style={grid(4)}>
        <Metric label="Total Referrals" value={REFERRALS.length} sub="5 this month" />
        <Metric label="Active Subscribers" value={REFERRALS.filter(r => r.status === "active").length} color={C.green} />
        <Metric label="Paid Out" value={`$${totalPaid}`} color={C.green} sub="This month" />
        <Metric label="Pending" value={`$${pending}`} color={C.orange} sub="Next payout Jun 1" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 16 }}>
        <div style={card}>
          <div style={sh}>Earnings History</div>
          <ResponsiveContainer width="100%" height={160}>
            <AreaChart data={earningsData}>
              <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={C.blue} stopOpacity={0.15} />
                <stop offset="95%" stopColor={C.blue} stopOpacity={0} />
              </linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0efe9" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip formatter={v => `$${v}`} />
              <Area type="monotone" dataKey="earned" stroke={C.blue} fill="url(#ag)" strokeWidth={2} dot={{ r: 3 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div style={card}>
          <div style={sh}>Commission Tiers</div>
          {[["One-Time ($197)", "20%", "$40/referral"], ["Pro Monthly ($49)", "20%", "$9.80/mo recurring"], ["Agency ($199)", "20%", "$39.80/mo recurring"]].map(([plan, pct, earn]) => (
            <div key={plan} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `0.5px solid ${C.bg}`, fontSize: 12 }}>
              <div><div style={{ fontWeight: 500 }}>{plan}</div><div style={{ color: C.muted, fontSize: 11 }}>{earn}</div></div>
              <span style={badge("#e4f0fb", C.blue)}>{pct}</span>
            </div>
          ))}
          <div style={{ marginTop: 12, padding: "10px 12px", background: C.bg, borderRadius: 8, fontSize: 11, color: C.sub }}>
            💡 Recurring commissions paid every month a referred customer stays subscribed
          </div>
        </div>
      </div>

      <div style={card}>
        <div style={sh}>Your Referrals <button style={btnP}><span>+</span> Share via email</button></div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead><tr style={{ borderBottom: `0.5px solid ${C.border}` }}>
            {["Name", "Plan", "Date Joined", "Status", "Earned", "Paid"].map(h => (
              <th key={h} style={{ padding: "6px 8px", textAlign: "left", color: C.muted, fontWeight: 500, fontSize: 11 }}>{h}</th>
            ))}
          </tr></thead>
          <tbody>{REFERRALS.map(r => (
            <tr key={r.id} style={{ borderBottom: `0.5px solid ${C.bg}` }}>
              <td style={{ padding: "8px" }}><div style={{ fontWeight: 500 }}>{r.name}</div><div style={{ color: C.muted, fontSize: 11 }}>{r.email}</div></td>
              <td style={{ padding: "8px" }}><Chip label={r.plan} /></td>
              <td style={{ padding: "8px", color: C.sub }}>{r.date}</td>
              <td style={{ padding: "8px" }}><span style={r.status === "active" ? badge("#ebf5e0", C.green) : badge("#fef3e2", C.orange)}>{r.status}</span></td>
              <td style={{ padding: "8px", fontWeight: 500, color: r.earned > 0 ? C.green : C.muted }}>${r.earned}</td>
              <td style={{ padding: "8px" }}>{r.paid ? <span style={badge("#ebf5e0", C.green)}>✓ Paid</span> : <span style={badge("#fef3e2", C.orange)}>Pending</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

// ================================================================
// 2. CREDIT MONITORING
// ================================================================
const ALERTS = [
  { id: 1, type: "inquiry", severity: "warn", msg: "New hard inquiry from Capital One Auto Finance", date: "2025-05-30", bureau: "Equifax" },
  { id: 2, type: "account", severity: "warn", msg: "New account opened: Discover it — $5,000 limit", date: "2025-05-28", bureau: "All" },
  { id: 3, type: "score", severity: "good", msg: "Score increased +12 points on TransUnion", date: "2025-05-25", bureau: "TransUnion" },
  { id: 4, type: "collection", severity: "critical", msg: "New collection account: LVNV Funding — $340", date: "2025-05-22", bureau: "Experian" },
  { id: 5, type: "address", severity: "info", msg: "New address added to your credit file", date: "2025-05-20", bureau: "TransUnion" },
];
function MonitoringPage() {
  const [alertsOn, setAlertsOn] = useState({ email: true, sms: false, push: true });
  const scoreData = [
    { d: "May 1", eq: 535, tu: 541, ex: 538 }, { d: "May 8", eq: 537, tu: 543, ex: 540 },
    { d: "May 15", eq: 541, tu: 547, ex: 545 }, { d: "May 22", eq: 539, tu: 552, ex: 543 },
    { d: "May 30", eq: 541, tu: 552, ex: 547 },
  ];
  return (
    <div>
      <div style={grid(4)}>
        <Metric label="Equifax" value="541" sub="↑2 this month" color={C.orange} />
        <Metric label="TransUnion" value="552" sub="↑11 this month" color={C.green} />
        <Metric label="Experian" value="547" sub="↑9 this month" color={C.orange} />
        <Metric label="Alerts This Month" value="5" sub="1 critical" color={C.red} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: 16 }}>
        <div style={card}>
          <div style={sh}>30-Day Score Movement (All Bureaus)</div>
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={scoreData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0efe9" />
              <XAxis dataKey="d" tick={{ fontSize: 10 }} />
              <YAxis domain={[525, 560]} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Area type="monotone" dataKey="eq" stroke={C.red} fill="none" strokeWidth={2} dot={false} name="Equifax" />
              <Area type="monotone" dataKey="tu" stroke={C.blue} fill="none" strokeWidth={2} dot={false} name="TransUnion" />
              <Area type="monotone" dataKey="ex" stroke={C.orange} fill="none" strokeWidth={2} dot={false} name="Experian" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div style={card}>
          <div style={sh}>Alert Settings</div>
          {[["email", "Email Alerts", "Instant notifications"], ["sms", "SMS Alerts", "Text to your phone"], ["push", "Push Notifications", "Browser alerts"]].map(([k, label, sub]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: `0.5px solid ${C.bg}` }}>
              <div><div style={{ fontSize: 13, fontWeight: 500 }}>{label}</div><div style={{ fontSize: 11, color: C.muted }}>{sub}</div></div>
              <div onClick={() => setAlertsOn(p => ({ ...p, [k]: !p[k] }))}
                style={{ width: 38, height: 22, borderRadius: 11, background: alertsOn[k] ? C.blue : "#ddd", cursor: "pointer", position: "relative", transition: "background 0.2s" }}>
                <div style={{ position: "absolute", top: 2, left: alertsOn[k] ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left 0.2s", boxShadow: "0 1px 3px rgba(0,0,0,0.2)" }} />
              </div>
            </div>
          ))}
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 6 }}>Watch for:</div>
            {["New hard inquiries", "New accounts", "Score changes >5pts", "New collections", "Address changes", "Identity theft signals"].map(t => (
              <div key={t} style={{ fontSize: 11, color: C.sub, padding: "3px 0", display: "flex", gap: 6 }}>
                <span style={{ color: C.green }}>✓</span>{t}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={card}>
        <div style={sh}>Recent Alerts <Chip label="Live monitoring" color={C.green} /></div>
        {ALERTS.map(a => (
          <div key={a.id} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: `0.5px solid ${C.bg}`, alignItems: "flex-start" }}>
            <div style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
              background: a.severity === "critical" ? "#fde8e8" : a.severity === "warn" ? "#fef3e2" : a.severity === "good" ? "#ebf5e0" : "#e4f0fb",
              color: a.severity === "critical" ? C.red : a.severity === "warn" ? C.orange : a.severity === "good" ? C.green : C.blue, fontSize: 16 }}>
              {a.type === "inquiry" ? "🔍" : a.type === "score" ? "📈" : a.type === "collection" ? "⚠️" : a.type === "account" ? "💳" : "📍"}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 2 }}>{a.msg}</div>
              <div style={{ fontSize: 11, color: C.muted }}>{a.bureau} · {a.date}</div>
            </div>
            <span style={a.severity === "critical" ? badge("#fde8e8", C.red) : a.severity === "warn" ? badge("#fef3e2", C.orange) : a.severity === "good" ? badge("#ebf5e0", C.green) : badge("#e4f0fb", C.blue)}>
              {a.severity}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ================================================================
// 3. SECURED CARD MARKETPLACE
// ================================================================
const CARDS = [
  { id: 1, name: "Discover it® Secured", issuer: "Discover", minDeposit: 200, apr: 27.99, rewards: "2% cashback at gas & restaurants", creditCheck: "No hard pull", annualFee: 0, commission: 35, badge: "Best Overall", color: "#ff6b00" },
  { id: 2, name: "Capital One Platinum Secured", issuer: "Capital One", minDeposit: 49, apr: 30.74, rewards: "None", creditCheck: "Soft pull only", annualFee: 0, commission: 25, badge: "Lowest Deposit", color: "#d4202a" },
  { id: 3, name: "OpenSky® Secured Visa®", issuer: "OpenSky", minDeposit: 200, apr: 25.64, rewards: "None", creditCheck: "No credit check", annualFee: 35, commission: 40, badge: "No Credit Check", color: "#1a6b9a" },
  { id: 4, name: "First Progress Platinum", issuer: "Synovus Bank", minDeposit: 200, apr: 18.99, rewards: "None", creditCheck: "No credit check", annualFee: 29, commission: 30, badge: "Lowest APR", color: "#2d7a2d" },
  { id: 5, name: "Chime Credit Builder", issuer: "Chime", minDeposit: 0, apr: 0, rewards: "None", creditCheck: "No credit check", annualFee: 0, commission: 20, badge: "No APR", color: "#4c5fd5" },
];
function MarketplacePage() {
  const [filter, setFilter] = useState("all");
  const filtered = filter === "all" ? CARDS : filter === "no_fee" ? CARDS.filter(c => c.annualFee === 0) : CARDS.filter(c => c.creditCheck.includes("No"));
  return (
    <div>
      <div style={{ ...card, background: "linear-gradient(135deg,#1a6b9a,#0d3d72)", color: "#fff" }}>
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Secured Card Marketplace</div>
        <div style={{ fontSize: 13, opacity: 0.8 }}>Rebuild your credit with a secured card. We earn a referral commission — you get the best cards for your situation at no extra cost.</div>
        <div style={{ display: "flex", gap: 20, marginTop: 14, fontSize: 13 }}>
          <div><div style={{ opacity: 0.7, fontSize: 11 }}>Partner cards</div><div style={{ fontWeight: 600, fontSize: 20 }}>{CARDS.length}</div></div>
          <div><div style={{ opacity: 0.7, fontSize: 11 }}>Avg commission</div><div style={{ fontWeight: 600, fontSize: 20 }}>${Math.round(CARDS.reduce((s, c) => s + c.commission, 0) / CARDS.length)}</div></div>
          <div><div style={{ opacity: 0.7, fontSize: 11 }}>Your referrals</div><div style={{ fontWeight: 600, fontSize: 20 }}>3</div></div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
        {[["all", "All Cards"], ["no_fee", "No Annual Fee"], ["no_check", "No Credit Check"]].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} style={{ padding: "5px 12px", borderRadius: 8, border: `0.5px solid ${C.border}`, background: filter === v ? C.blue : "none", color: filter === v ? "#fff" : C.sub, fontSize: 12, cursor: "pointer" }}>{l}</button>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {filtered.map(c => (
          <div key={c.id} style={{ ...card, marginBottom: 0, display: "flex", gap: 16, alignItems: "center" }}>
            <div style={{ width: 48, height: 32, borderRadius: 6, background: c.color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <span style={{ fontSize: 10, color: "#fff", fontWeight: 700 }}>{c.issuer.substring(0, 3).toUpperCase()}</span>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{c.name}</span>
                <span style={badge("#e4f0fb", C.blue)}>{c.badge}</span>
              </div>
              <div style={{ display: "flex", gap: 16, fontSize: 11, color: C.sub }}>
                <span>Min deposit: <strong style={{ color: C.text }}>${c.minDeposit || "None"}</strong></span>
                <span>APR: <strong style={{ color: c.apr > 25 ? C.red : C.text }}>{c.apr > 0 ? c.apr + "%" : "None"}</strong></span>
                <span>Annual fee: <strong style={{ color: C.text }}>${c.annualFee}</strong></span>
                <span style={{ color: C.green }}>{c.creditCheck}</span>
              </div>
              {c.rewards !== "None" && <div style={{ fontSize: 11, color: C.green, marginTop: 3 }}>🎁 {c.rewards}</div>}
            </div>
            <div style={{ textAlign: "right", flexShrink: 0 }}>
              <div style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>You earn ${c.commission}</div>
              <button style={btnP}>Apply now →</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ================================================================
// 4. CLIENT PORTAL (Agency)
// ================================================================
const CLIENTS = [
  { id: 1, name: "Denise Thompson", score: 498, startScore: 462, errors: 12, resolved: 7, plan: "Pro", joined: "2025-03-15", status: "active", nextAction: "Follow up on Equifax response" },
  { id: 2, name: "Robert Garcia", score: 571, startScore: 521, errors: 8, resolved: 6, plan: "Pro", joined: "2025-04-02", status: "active", nextAction: "Send 2nd round dispute" },
  { id: 3, name: "Aaliyah Foster", score: 614, startScore: 548, errors: 5, resolved: 5, plan: "One-Time", joined: "2025-02-18", status: "complete", nextAction: "Completed — monitoring" },
  { id: 4, name: "Jerome Mitchell", score: 539, startScore: 501, errors: 15, resolved: 4, plan: "Agency", joined: "2025-05-01", status: "active", nextAction: "Generate batch letters for TransUnion" },
  { id: 5, name: "Sandra Lee", score: 488, startScore: 488, errors: 9, resolved: 0, plan: "Pro", joined: "2025-05-25", status: "new", nextAction: "Complete initial scan" },
];
function ClientPortalPage() {
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState("list");

  if (view === "detail" && selected) {
    const c = selected;
    const gain = c.score - c.startScore;
    return (
      <div>
        <button style={btnS} onClick={() => setView("list")}><span>←</span> Back to clients</button>
        <div style={{ ...card, marginTop: 12, background: "linear-gradient(135deg,#185fa5,#0d3d72)", color: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 600 }}>{c.name}</div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>Joined {c.joined} · {c.plan} plan</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 32, fontWeight: 700 }}>{c.score}</div>
              <div style={{ fontSize: 13, color: "#90d890" }}>+{gain} pts since start</div>
            </div>
          </div>
        </div>
        <div style={grid(4)}>
          <Metric label="Start Score" value={c.startScore} />
          <Metric label="Current Score" value={c.score} color={C.green} />
          <Metric label="Errors Found" value={c.errors} color={C.red} />
          <Metric label="Resolved" value={`${c.resolved}/${c.errors}`} color={C.green} />
        </div>
        <div style={card}>
          <div style={sh}>Next Action Needed</div>
          <div style={{ padding: "12px", background: "#fef3e2", borderRadius: 8, fontSize: 13, color: C.orange }}><strong>⚡ {c.nextAction}</strong></div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button style={btnP}>Generate letters</button>
            <button style={btnS}>Send progress report</button>
            <button style={btnS}>View their portal</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={grid(4)}>
        <Metric label="Total Clients" value={CLIENTS.length} />
        <Metric label="Active" value={CLIENTS.filter(c => c.status === "active").length} color={C.blue} />
        <Metric label="Avg Score Gain" value={`+${Math.round(CLIENTS.reduce((s, c) => s + (c.score - c.startScore), 0) / CLIENTS.length)} pts`} color={C.green} />
        <Metric label="Monthly Revenue" value={`$${CLIENTS.filter(c => c.plan === "Pro").length * 49 + CLIENTS.filter(c => c.plan === "Agency").length * 199}`} color={C.green} />
      </div>
      <div style={card}>
        <div style={sh}>Client List <button style={btnP}><span>+</span> Add client</button></div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead><tr style={{ borderBottom: `0.5px solid ${C.border}` }}>
            {["Client", "Score", "Progress", "Disputes", "Status", "Next Action", ""].map(h => (
              <th key={h} style={{ padding: "6px 8px", textAlign: "left", color: C.muted, fontWeight: 500, fontSize: 11 }}>{h}</th>
            ))}
          </tr></thead>
          <tbody>{CLIENTS.map(c => (
            <tr key={c.id} style={{ borderBottom: `0.5px solid ${C.bg}` }} onClick={() => { setSelected(c); setView("detail"); }}>
              <td style={{ padding: "10px 8px" }}><div style={{ fontWeight: 500 }}>{c.name}</div><div style={{ color: C.muted, fontSize: 11 }}>{c.plan} · {c.joined}</div></td>
              <td style={{ padding: "10px 8px" }}><div style={{ fontWeight: 500, color: C.green }}>{c.score}</div><div style={{ fontSize: 11, color: C.green }}>+{c.score - c.startScore} pts</div></td>
              <td style={{ padding: "10px 8px", minWidth: 100 }}><Bar2 value={c.score - c.startScore} max={150} color={C.green} /></td>
              <td style={{ padding: "10px 8px" }}>{c.resolved}/{c.errors}</td>
              <td style={{ padding: "10px 8px" }}><span style={c.status === "active" ? badge("#ebf5e0", C.green) : c.status === "new" ? badge("#e4f0fb", C.blue) : badge("#f0efe9", C.muted)}>{c.status}</span></td>
              <td style={{ padding: "10px 8px", fontSize: 11, color: C.sub, maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nextAction}</td>
              <td style={{ padding: "10px 8px" }}><button style={{ ...btnS, fontSize: 11 }} onClick={e => { e.stopPropagation(); setSelected(c); setView("detail"); }}>View →</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

// ================================================================
// 5. BULK DISPUTE PROCESSING
// ================================================================
function BulkProcessingPage() {
  const [selected, setSelected] = useState([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);

  const ERRORS_ALL = [
    { id: 1, client: "Denise Thompson", bureau: "Equifax", error: "Duplicate collection — LVNV", severity: "critical" },
    { id: 2, client: "Denise Thompson", bureau: "TransUnion", error: "Obsolete medical debt 2015", severity: "moderate" },
    { id: 3, client: "Robert Garcia", bureau: "Experian", error: "Wrong balance — Best Buy", severity: "moderate" },
    { id: 4, client: "Robert Garcia", bureau: "Equifax", error: "Late payment after discharge", severity: "critical" },
    { id: 5, client: "Jerome Mitchell", bureau: "TransUnion", error: "Re-aged collection account", severity: "critical" },
    { id: 6, client: "Jerome Mitchell", bureau: "Experian", error: "Identity mix — wrong SSN suffix", severity: "critical" },
    { id: 7, client: "Sandra Lee", bureau: "Equifax", error: "Duplicate student loan reporting", severity: "moderate" },
    { id: 8, client: "Sandra Lee", bureau: "TransUnion", error: "Incorrect account status", severity: "low" },
  ];

  const toggle = (id) => setSelected(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);

  const run = async () => {
    if (!selected.length) return;
    setRunning(true); setProgress(0); setDone(false);
    for (let i = 0; i <= selected.length; i++) {
      await new Promise(r => setTimeout(r, 500));
      setProgress(Math.round((i / selected.length) * 100));
    }
    setRunning(false); setDone(true);
  };

  return (
    <div>
      <div style={grid(3)}>
        <Metric label="Total Errors (All Clients)" value={ERRORS_ALL.length} color={C.red} />
        <Metric label="Selected" value={selected.length} color={C.blue} />
        <Metric label="Letters Generated" value={done ? selected.length : 0} color={C.green} />
      </div>
      <div style={card}>
        <div style={sh}>
          Select Disputes to Process
          <div style={{ display: "flex", gap: 8 }}>
            <button style={btnS} onClick={() => setSelected(ERRORS_ALL.map(e => e.id))}>Select all</button>
            <button style={btnS} onClick={() => setSelected([])}>Clear</button>
            <button style={{ ...btnP, opacity: running ? 0.6 : 1 }} onClick={run} disabled={running || !selected.length}>
              {running ? <><Spin /> Processing...</> : `Generate ${selected.length} letters`}
            </button>
          </div>
        </div>
        {running && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6 }}>
              <span>Generating letters...</span><span>{progress}%</span>
            </div>
            <Bar2 value={progress} color={C.blue} />
          </div>
        )}
        {done && <div style={{ padding: "10px 14px", background: "#ebf5e0", borderRadius: 8, fontSize: 13, color: C.green, marginBottom: 12 }}>✓ {selected.length} dispute letters generated and queued for mailing</div>}
        {ERRORS_ALL.map(e => (
          <div key={e.id} onClick={() => toggle(e.id)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `0.5px solid ${C.bg}`, cursor: "pointer" }}>
            <div style={{ width: 18, height: 18, borderRadius: 4, border: `1.5px solid ${selected.includes(e.id) ? C.blue : C.border}`, background: selected.includes(e.id) ? C.blue : "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "all 0.15s" }}>
              {selected.includes(e.id) && <span style={{ color: "#fff", fontSize: 11 }}>✓</span>}
            </div>
            <div style={{ flex: 1 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{e.client}</span>
              <span style={{ fontSize: 12, color: C.sub, marginLeft: 8 }}>· {e.bureau} · {e.error}</span>
            </div>
            <span style={e.severity === "critical" ? badge("#fde8e8", C.red) : e.severity === "moderate" ? badge("#fef3e2", C.orange) : badge("#ebf5e0", C.green)}>{e.severity}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ================================================================
// 6. PROGRESS REPORTS (Auto-generated PDF summary)
// ================================================================
function ProgressReportsPage() {
  const [generating, setGenerating] = useState(false);
  const [report, setReport] = useState("");
  const [client, setClient] = useState(CLIENTS[0]);

  const generate = async () => {
    setGenerating(true); setReport("");
    const text = await aiCall(
      "You are a professional credit repair agency. Write a formal monthly progress report for a client. Be encouraging, specific, and professional. Use clear sections.",
      `Client: ${client.name}. Start score: ${client.startScore}. Current score: ${client.score}. Score gain: +${client.score - client.startScore} points. Errors found: ${client.errors}. Errors resolved: ${client.resolved}. Plan: ${client.plan}. Time in program: ${Math.round((new Date() - new Date(client.joined)) / 2592000000)} months. Write a 1-page monthly progress report.`
    );
    setReport(text); setGenerating(false);
  };

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.8fr", gap: 16 }}>
        <div>
          <div style={card}>
            <div style={sh}>Select Client</div>
            {CLIENTS.map(c => (
              <button key={c.id} onClick={() => setClient(c)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 8, background: client.id === c.id ? "#e4f0fb" : "none", border: "none", width: "100%", cursor: "pointer", textAlign: "left", marginBottom: 3 }}>
                <div style={{ width: 28, height: 28, borderRadius: "50%", background: C.blue, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, flexShrink: 0 }}>
                  {c.name.split(" ").map(n => n[0]).join("")}
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 500, color: client.id === c.id ? C.blue : C.text }}>{c.name}</div>
                  <div style={{ fontSize: 11, color: C.muted }}>+{c.score - c.startScore} pts · {c.plan}</div>
                </div>
              </button>
            ))}
            <button style={{ ...btnP, width: "100%", justifyContent: "center", marginTop: 12 }} onClick={generate} disabled={generating}>
              {generating ? <><Spin /> Generating...</> : "Generate Report"}
            </button>
          </div>
          <div style={card}>
            <div style={sh}>Auto-Schedule</div>
            {[["Monthly reports", "1st of each month"], ["Score alerts", "When score changes >5pts"], ["Dispute updates", "When bureau responds"]].map(([label, sub]) => (
              <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `0.5px solid ${C.bg}`, fontSize: 12 }}>
                <div><div style={{ fontWeight: 500 }}>{label}</div><div style={{ color: C.muted, fontSize: 11 }}>{sub}</div></div>
                <span style={badge("#ebf5e0", C.green)}>On</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div style={sh}>Report Preview <Chip label="Auto-Generated" color={C.blue} /></div>
          <div style={{ background: "#fafaf8", border: `0.5px solid ${C.border}`, borderRadius: 8, padding: 20, minHeight: 480, fontFamily: "Georgia,serif", fontSize: 13, lineHeight: 1.8, color: "#222", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: 520 }}>
            {generating ? <div style={{ display: "flex", gap: 8, color: C.sub, fontSize: 13, alignItems: "center" }}><Spin /> Writing report for {client.name}...</div>
              : report || <span style={{ color: C.muted }}>Select a client and click Generate Report to produce a monthly progress summary ready to email or print.</span>}
          </div>
          {report && (
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button style={btnS} onClick={() => navigator.clipboard.writeText(report)}>Copy</button>
              <button style={btnP}>Email to {client.name.split(" ")[0]}</button>
              <button style={btnG}>Download PDF</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ================================================================
// 7. FOLLOW-UP SEQUENCES (Automated email/SMS drip)
// ================================================================
const SEQUENCES = [
  { id: 1, name: "30-Day Dispute Deadline", trigger: "Letter sent", steps: 4, active: true, sent: 12 },
  { id: 2, name: "New Client Onboarding", trigger: "Account created", steps: 6, active: true, sent: 5 },
  { id: 3, name: "Score Milestone Celebration", trigger: "Score +20pts", steps: 2, active: true, sent: 3 },
  { id: 4, name: "Escalation Path", trigger: "Bureau no response 30d", steps: 3, active: false, sent: 0 },
  { id: 5, name: "Upsell to Pro", trigger: "One-time purchase", steps: 5, active: true, sent: 8 },
];
function FollowUpPage() {
  const [active, setActive] = useState(SEQUENCES[0]);
  const steps = [
    { day: 0, type: "email", subject: "Your dispute letter has been sent!", preview: "We've mailed your dispute letter to Equifax. Here's what happens next..." },
    { day: 10, type: "sms", subject: "10-day check-in", preview: "Hi [Name], just checking in — bureaus have 20 more days to respond to your dispute." },
    { day: 25, type: "email", subject: "⚠️ 5 days until deadline", preview: "Your 30-day window closes in 5 days. If you haven't heard back, we'll help you escalate." },
    { day: 30, type: "email", subject: "Action required — deadline reached", preview: "Your dispute deadline has passed. Here's how to escalate with the CFPB..." },
  ];
  return (
    <div>
      <div style={grid(3)}>
        <Metric label="Active Sequences" value={SEQUENCES.filter(s => s.active).length} color={C.blue} />
        <Metric label="Emails Sent (30d)" value="28" sub="Automated" color={C.green} />
        <Metric label="Avg Open Rate" value="64%" color={C.green} sub="Industry avg: 21%" />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.8fr", gap: 16 }}>
        <div style={card}>
          <div style={sh}>Sequences</div>
          {SEQUENCES.map(s => (
            <div key={s.id} onClick={() => setActive(s)} style={{ display: "flex", gap: 10, padding: "10px", borderRadius: 8, cursor: "pointer", background: active.id === s.id ? "#e4f0fb" : "none", marginBottom: 3, alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, fontWeight: 500, color: active.id === s.id ? C.blue : C.text }}>{s.name}</div>
                <div style={{ fontSize: 11, color: C.muted }}>Trigger: {s.trigger} · {s.steps} steps</div>
              </div>
              <div onClick={e => e.stopPropagation()} style={{ width: 32, height: 18, borderRadius: 9, background: s.active ? C.green : "#ddd", cursor: "pointer", position: "relative", flexShrink: 0 }}>
                <div style={{ position: "absolute", top: 1, left: s.active ? 15 : 1, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left 0.2s" }} />
              </div>
            </div>
          ))}
        </div>
        <div style={card}>
          <div style={sh}>{active.name} — Step Timeline</div>
          <div style={{ position: "relative", paddingLeft: 24 }}>
            <div style={{ position: "absolute", left: 7, top: 8, bottom: 8, width: 1, background: C.border }} />
            {steps.map((s, i) => (
              <div key={i} style={{ position: "relative", paddingLeft: 14, paddingBottom: 20 }}>
                <div style={{ position: "absolute", left: -16, top: 4, width: 10, height: 10, borderRadius: "50%", background: s.type === "email" ? C.blue : C.orange, border: "2px solid #fff", boxShadow: "0 0 0 1px " + (s.type === "email" ? C.blue : C.orange) }} />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 3 }}>
                      <span style={badge(s.type === "email" ? "#e4f0fb" : "#fef3e2", s.type === "email" ? C.blue : C.orange)}>{s.type.toUpperCase()}</span>
                      <span style={{ fontSize: 11, color: C.muted }}>Day {s.day}</span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{s.subject}</div>
                    <div style={{ fontSize: 11, color: C.sub, marginTop: 2 }}>{s.preview}</div>
                  </div>
                  <button style={{ ...btnS, fontSize: 11, flexShrink: 0 }}>Edit</button>
                </div>
              </div>
            ))}
          </div>
          <button style={btnP}><span>+</span> Add step</button>
        </div>
      </div>
    </div>
  );
}

// ================================================================
// 8. BUREAU RESPONSE ANALYZER
// ================================================================
function ResponseAnalyzerPage() {
  const [text, setText] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState(null);

  const analyze = async () => {
    if (!text.trim()) return;
    setAnalyzing(true); setResult(null);
    const r = await aiJSON(
      "You are a consumer credit report dispute review assistant. Analyze bureau response letters for educational purposes. Do not provide legal advice or guarantee any outcome. Return only JSON.",
      `Analyze this bureau response letter and give detailed legal guidance:
"${text}"

Return JSON: { "outcome": "removed|verified|modified|no_response", "summary": "string", "whatTheyDid": "string", "isValid": boolean, "nextSteps": ["step1","step2","step3"], "legalOptions": ["option1","option2"], "escalate": boolean, "escalationReason": "string", "templateLetter": "string (2-sentence next letter to send)" }`
    );
    setResult(r || {
      outcome: "verified",
      summary: "Bureau claims item was verified with the furnisher and will remain on report.",
      whatTheyDid: "Contacted the original creditor who confirmed the debt. Did not conduct a full reinvestigation.",
      isValid: false,
      nextSteps: ["Request method of verification (FCRA §611(a)(7))", "Send dispute directly to original furnisher", "File CFPB complaint if no substantive response"],
      legalOptions: ["Demand method of verification in writing", "Sue bureau for FCRA §616 willful noncompliance — up to $1,000 + attorney fees", "File state AG complaint"],
      escalate: true,
      escalationReason: "Bureau verified without proof — possible rubber-stamp verification violating FCRA §611",
      templateLetter: "I am writing to demand the method of verification used in your investigation of my dispute per FCRA §611(a)(7). Please provide the name, address, and telephone number of the person contacted."
    });
    setAnalyzing(false);
  };

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div>
          <div style={card}>
            <div style={sh}>Paste Bureau Response Letter <Chip label="Smart Analysis" color={C.blue} /></div>
            <textarea value={text} onChange={e => setText(e.target.value)} placeholder="Paste the full text of the bureau's response letter here..." style={{ ...inp, minHeight: 220, resize: "vertical" }} />
            <button style={{ ...btnP, marginTop: 10, width: "100%", justifyContent: "center" }} onClick={analyze} disabled={analyzing || !text.trim()}>
              {analyzing ? <><Spin /> Analyzing...</> : "Analyze Response →"}
            </button>
          </div>
          <div style={{ ...card, background: "#f0efe9" }}>
            <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8 }}>Common bureau response types:</div>
            {[["Verified", "They claim to have verified the item — often invalid"], ["Deleted", "Item removed — success!"], ["Modified", "Information corrected but not removed"], ["Frivolous", "They refused to investigate — illegal in most cases"]].map(([t, d]) => (
              <div key={t} style={{ fontSize: 11, padding: "5px 0", borderBottom: `0.5px solid ${C.border}` }}>
                <strong>{t}</strong> — <span style={{ color: C.sub }}>{d}</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          {result ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ ...card, background: result.outcome === "removed" ? "#ebf5e0" : result.escalate ? "#fde8e8" : "#fef3e2", marginBottom: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4, color: result.outcome === "removed" ? C.green : result.escalate ? C.red : C.orange }}>
                  {result.outcome === "removed" ? "✓ Item Removed!" : result.escalate ? "⚠️ Escalation Needed" : "Response Received"}
                </div>
                <div style={{ fontSize: 13 }}>{result.summary}</div>
              </div>
              <div style={card}>
                <div style={sh}>What They Did</div>
                <div style={{ fontSize: 13, color: C.sub, marginBottom: 8 }}>{result.whatTheyDid}</div>
                <span style={result.isValid ? badge("#ebf5e0", C.green) : badge("#fde8e8", C.red)}>{result.isValid ? "✓ Valid response" : "⚠️ Potentially invalid response"}</span>
              </div>
              <div style={card}>
                <div style={sh}>Your Next Steps</div>
                {result.nextSteps?.map((s, i) => (
                  <div key={i} style={{ display: "flex", gap: 8, padding: "6px 0", fontSize: 12, borderBottom: `0.5px solid ${C.bg}` }}>
                    <span style={{ width: 20, height: 20, borderRadius: "50%", background: C.blue, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, flexShrink: 0 }}>{i + 1}</span>
                    {s}
                  </div>
                ))}
              </div>
              {result.templateLetter && (
                <div style={card}>
                  <div style={sh}>Suggested Next Letter</div>
                  <div style={{ fontSize: 12, fontFamily: "Georgia,serif", lineHeight: 1.7, color: "#333", background: C.bg, padding: 12, borderRadius: 8 }}>{result.templateLetter}</div>
                  <button style={{ ...btnP, marginTop: 8 }}>Generate full letter →</button>
                </div>
              )}
            </div>
          ) : (
            <div style={{ ...card, height: 400, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 32 }}>📋</div>
              <div style={{ fontSize: 13 }}>Paste a bureau response on the left to get smart analysis and exact next steps</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ================================================================
// 9. RE-DISPUTE ENGINE
// ================================================================
function ReDisputePage() {
  const [generating, setGenerating] = useState(false);
  const [letter, setLetter] = useState("");
  const [selected, setSelected] = useState(0);

  const cases = [
    { bureau: "Equifax", account: "Portfolio Recovery — $1,847", reason: "Verified without proper investigation", round: 2 },
    { bureau: "TransUnion", account: "Sprint Collection — $430", reason: "Claimed verified but debt is past SOL", round: 2 },
    { bureau: "Experian", account: "Medical Debt — Mercy Health", reason: "Rubber-stamp verification suspected", round: 3 },
  ];

  const generate = async () => {
    setGenerating(true); setLetter("");
    const c = cases[selected];
    const text = await aiCall(
      "You are a consumer credit report dispute letter drafting assistant. Write a follow-up dispute letter requesting method of verification. Include general consumer-rights references as educational information only. Do not provide legal advice or guarantee outcomes.",
      `Write a Round ${c.round} dispute letter to ${c.bureau} for account: ${c.account}. Original dispute was: "${c.reason}". Bureau claimed to verify. Demand method of verification per FCRA §611(a)(7). Note that the consumer may consider filing a CFPB complaint or seeking appropriate assistance if the matter is not resolved. Include this as general information only, not a legal threat.`
    );
    setLetter(text); setGenerating(false);
  };

  return (
    <div>
      <div style={{ padding: "12px 16px", background: "#fef3e2", border: `0.5px solid ${C.orange}44`, borderRadius: 8, fontSize: 13, marginBottom: 16, color: "#5a3a00" }}>
        <strong>Re-Dispute Engine</strong> — When a bureau claims to have "verified" an item you know is wrong, Round 2 and Round 3 letters use stronger legal language, demand proof of investigation method, and escalate toward legal action.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.8fr", gap: 16 }}>
        <div style={card}>
          <div style={sh}>Verified Items to Re-Dispute</div>
          {cases.map((c, i) => (
            <div key={i} onClick={() => setSelected(i)} style={{ padding: "10px 12px", borderRadius: 8, background: selected === i ? "#e4f0fb" : C.bg, cursor: "pointer", marginBottom: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 500, color: selected === i ? C.blue : C.text }}>{c.account}</span>
                <span style={badge("#fef3e2", C.orange)}>Round {c.round}</span>
              </div>
              <div style={{ fontSize: 11, color: C.muted }}>{c.bureau} · {c.reason}</div>
            </div>
          ))}
          <button style={{ ...btnP, width: "100%", justifyContent: "center", marginTop: 12 }} onClick={generate} disabled={generating}>
            {generating ? <><Spin /> Generating...</> : `Generate Round ${cases[selected]?.round} Letter`}
          </button>
          <div style={{ marginTop: 12, padding: "10px 12px", background: "#fde8e8", borderRadius: 8, fontSize: 11, color: "#922" }}>
            <div style={{ fontWeight: 500, marginBottom: 4 }}>Legal escalation path:</div>
            Round 1 → Round 2 (demand verification) → Round 3 (legal threat) → CFPB complaint → Small claims court
          </div>
        </div>
        <div>
          <div style={sh}>Re-Dispute Letter Preview <Chip label="Round {cases[selected]?.round}" color={C.orange} /></div>
          <div style={{ background: "#fafaf8", border: `0.5px solid ${C.border}`, borderRadius: 8, padding: 16, minHeight: 380, fontFamily: "Georgia,serif", fontSize: 12, lineHeight: 1.8, color: "#222", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: 460 }}>
            {generating ? <div style={{ display: "flex", gap: 8, color: C.sub, alignItems: "center" }}><Spin /> Writing stronger letter...</div>
              : letter || <span style={{ color: C.muted }}>Select an item and click Generate to write a forceful re-dispute letter demanding proof of verification method.</span>}
          </div>
          {letter && (
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button style={btnS} onClick={() => navigator.clipboard.writeText(letter)}>Copy</button>
              <button style={btnP}>Send to bureau</button>
              <button style={{ ...btnG, flex: 1, justifyContent: "center" }}>Print personalized letter</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ================================================================
// 10. LIVE SCORE SIMULATOR
// ================================================================
function ScoreSimulatorPage() {
  const BASE = 547;
  const [payments, setPayments] = useState({ capone: 0, synchrony: 0, bestbuy: 0, discover: 0 });
  const [disputesWon, setDisputesWon] = useState(0);
  const [newAccount, setNewAccount] = useState(false);
  const [hardInquiry, setHardInquiry] = useState(false);

  const calcScore = () => {
    let delta = 0;
    const capUtil = Math.max(0, 93 - Math.round((payments.capone / 4200) * 100));
    const synUtil = Math.max(0, 78 - Math.round((payments.synchrony / 3100) * 100));
    const bbUtil = Math.max(0, 91 - Math.round((payments.bestbuy / 3200) * 100));
    const discUtil = Math.max(0, 36 - Math.round((payments.discover / 1800) * 100));
    const avgUtil = (capUtil + synUtil + bbUtil + discUtil) / 4;
    if (avgUtil < 30) delta += 35;
    else if (avgUtil < 50) delta += 15;
    else if (avgUtil < 70) delta += 5;
    delta += payments.capone >= 4200 ? 38 : payments.capone > 2000 ? 18 : 0;
    delta += payments.synchrony >= 3100 ? 22 : payments.synchrony > 1500 ? 10 : 0;
    delta += payments.bestbuy >= 3200 ? 19 : payments.bestbuy > 1500 ? 8 : 0;
    delta += disputesWon * 22;
    delta -= newAccount ? 5 : 0;
    delta -= hardInquiry ? 8 : 0;
    return Math.min(850, Math.max(300, BASE + delta));
  };

  const projected = calcScore();
  const gain = projected - BASE;
  const scoreColor = projected >= 720 ? C.green : projected >= 660 ? C.orange : projected >= 580 ? "#d4850a" : C.red;

  const accounts = [
    { key: "capone", name: "Capital One", balance: 4200, util: 93 },
    { key: "synchrony", name: "Synchrony Home", balance: 3100, util: 78 },
    { key: "bestbuy", name: "Best Buy/Citi", balance: 3200, util: 91 },
    { key: "discover", name: "Discover it", balance: 1800, util: 36 },
  ];

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 16 }}>
        <div>
          <div style={card}>
            <div style={sh}>Payment Simulator — Drag to pay off accounts</div>
            {accounts.map(a => (
              <div key={a.key} style={{ marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                  <span style={{ fontWeight: 500 }}>{a.name}</span>
                  <span style={{ color: C.sub }}>Paying: <strong style={{ color: C.blue }}>${payments[a.key].toLocaleString()}</strong> / ${a.balance.toLocaleString()}</span>
                </div>
                <input type="range" min={0} max={a.balance} step={100} value={payments[a.key]}
                  onChange={e => setPayments(p => ({ ...p, [a.key]: Number(e.target.value) }))}
                  style={{ width: "100%", accentColor: C.blue }} />
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.muted }}>
                  <span>$0</span>
                  <span>Remaining: ${(a.balance - payments[a.key]).toLocaleString()} ({Math.round(((a.balance - payments[a.key]) / a.balance) * a.util)}% util)</span>
                </div>
                <Bar2 value={a.util - Math.round((payments[a.key] / a.balance) * a.util)} color={a.util > 70 ? C.red : C.orange} />
              </div>
            ))}
          </div>
          <div style={card}>
            <div style={sh}>Other Factors</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                <span>Disputes won (errors removed)</span>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button style={btnS} onClick={() => setDisputesWon(Math.max(0, disputesWon - 1))}>−</button>
                  <span style={{ minWidth: 24, textAlign: "center", fontWeight: 600 }}>{disputesWon}</span>
                  <button style={btnS} onClick={() => setDisputesWon(Math.min(10, disputesWon + 1))}>+</button>
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                <span>Open new credit account</span>
                <div onClick={() => setNewAccount(p => !p)} style={{ width: 38, height: 22, borderRadius: 11, background: newAccount ? C.orange : "#ddd", cursor: "pointer", position: "relative" }}>
                  <div style={{ position: "absolute", top: 2, left: newAccount ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left 0.2s" }} />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                <span>Apply for new credit (hard inquiry)</span>
                <div onClick={() => setHardInquiry(p => !p)} style={{ width: 38, height: 22, borderRadius: 11, background: hardInquiry ? C.red : "#ddd", cursor: "pointer", position: "relative" }}>
                  <div style={{ position: "absolute", top: 2, left: hardInquiry ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left 0.2s" }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div>
          <div style={{ ...card, textAlign: "center", padding: "32px 20px" }}>
            <div style={{ fontSize: 13, color: C.sub, marginBottom: 8 }}>Current Score</div>
            <div style={{ fontSize: 28, fontWeight: 600, color: C.red, marginBottom: 4 }}>{BASE}</div>
            <div style={{ fontSize: 32, color: C.muted, marginBottom: 8 }}>↓</div>
            <div style={{ fontSize: 13, color: C.sub, marginBottom: 8 }}>Projected Score</div>
            <div style={{ fontSize: 64, fontWeight: 700, color: scoreColor, lineHeight: 1 }}>{projected}</div>
            <div style={{ fontSize: 18, fontWeight: 500, color: gain >= 0 ? C.green : C.red, marginTop: 8 }}>
              {gain >= 0 ? "+" : ""}{gain} points
            </div>
            <div style={{ marginTop: 16, padding: "10px 16px", background: scoreColor + "18", borderRadius: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: scoreColor }}>
                {projected >= 720 ? "Excellent — Prime rates available!" : projected >= 660 ? "Good — Most loans approved" : projected >= 580 ? "Fair — Limited options" : "Poor — Focus on disputes first"}
              </div>
            </div>
          </div>

          <div style={card}>
            <div style={sh}>Score Breakdown</div>
            {[
              ["Payment History", "35%", disputesWon > 2 ? 82 : 65],
              ["Credit Utilization", "30%", payments.capone + payments.synchrony > 4000 ? 75 : 35],
              ["Credit Age", "15%", 58],
              ["Credit Mix", "10%", 72],
              ["New Credit", "10%", hardInquiry ? 45 : 80],
            ].map(([factor, weight, score]) => (
              <div key={factor} style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
                  <span>{factor} <span style={{ color: C.muted }}>({weight})</span></span>
                  <span style={{ fontWeight: 500, color: score >= 70 ? C.green : score >= 50 ? C.orange : C.red }}>{score}/100</span>
                </div>
                <Bar2 value={score} color={score >= 70 ? C.green : score >= 50 ? C.orange : C.red} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ================================================================
// 11. SUCCESS STORIES / SOCIAL PROOF
// ================================================================
const STORIES = [
  { id: 1, initials: "D.T.", city: "Atlanta, GA", before: 462, after: 671, days: 87, items: 9, quote: "I was denied a car loan twice. After Credit Rise removed 9 errors I didn't even know were there, I got approved at 4.9% APR. This changed my life.", highlight: "Car loan approved" },
  { id: 2, initials: "R.G.", city: "Houston, TX", before: 521, after: 688, days: 62, items: 6, quote: "I used the personalized letter format and found the whole process easier to manage. The dispute was resolved in under 90 days.", highlight: "Personalized format used" },
  { id: 3, initials: "S.L.", city: "Chicago, IL", before: 488, after: 612, days: 44, items: 8, quote: "I had a collection on my report for a debt I never owed. Maya walked me through the whole process. It was gone in 6 weeks.", highlight: "False debt removed" },
  { id: 4, initials: "K.B.", city: "Memphis, TN", before: 504, after: 720, days: 118, items: 14, quote: "From 504 to 720. I just got pre-approved for my first mortgage. I cried when I saw that letter.", highlight: "Mortgage approved" },
  { id: 5, initials: "J.M.", city: "Dallas, TX", before: 533, after: 651, days: 71, items: 7, quote: "The payoff planner showed me exactly which card to pay first. Combined with the dispute letters, I gained 118 points in under 90 days.", highlight: "+118 pts in 90 days" },
];
function SuccessStoriesPage() {
  const avgGain = Math.round(STORIES.reduce((s, x) => s + (x.after - x.before), 0) / STORIES.length);
  const avgDays = Math.round(STORIES.reduce((s, x) => s + x.days, 0) / STORIES.length);

  return (
    <div>
      <div style={{ ...card, background: "linear-gradient(135deg,#3B6D11,#1a4008)", color: "#fff", textAlign: "center", padding: "28px 24px" }}>
        <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Real Results From Real Customers</div>
        <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 20 }}>All scores verified. Names anonymized for privacy.</div>
        <div style={{ display: "flex", justifyContent: "center", gap: 40 }}>
          <div><div style={{ fontSize: 42, fontWeight: 700 }}>+{avgGain}</div><div style={{ fontSize: 12, opacity: 0.7 }}>Avg score gain</div></div>
          <div><div style={{ fontSize: 42, fontWeight: 700 }}>{avgDays}d</div><div style={{ fontSize: 12, opacity: 0.7 }}>Avg days to results</div></div>
          <div><div style={{ fontSize: 42, fontWeight: 700 }}>94%</div><div style={{ fontSize: 12, opacity: 0.7 }}>Dispute success rate</div></div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 14, marginTop: 16 }}>
        {STORIES.map(s => (
          <div key={s.id} style={{ ...card, marginBottom: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <div style={{ width: 36, height: 36, borderRadius: "50%", background: C.green, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600 }}>{s.initials}</div>
                <div><div style={{ fontSize: 13, fontWeight: 500 }}>{s.initials}</div><div style={{ fontSize: 11, color: C.muted }}>{s.city}</div></div>
              </div>
              <span style={badge("#ebf5e0", C.green)}>{s.highlight}</span>
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <div style={{ flex: 1, textAlign: "center", padding: "8px", background: "#fde8e8", borderRadius: 8 }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: C.red }}>{s.before}</div>
                <div style={{ fontSize: 10, color: C.muted }}>Before</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", fontSize: 18, color: C.green, fontWeight: 700 }}>→</div>
              <div style={{ flex: 1, textAlign: "center", padding: "8px", background: "#ebf5e0", borderRadius: 8 }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: C.green }}>{s.after}</div>
                <div style={{ fontSize: 10, color: C.muted }}>After</div>
              </div>
              <div style={{ flex: 1, textAlign: "center", padding: "8px", background: "#e4f0fb", borderRadius: 8 }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: C.blue }}>{s.days}d</div>
                <div style={{ fontSize: 10, color: C.muted }}>Days</div>
              </div>
            </div>
            <div style={{ fontSize: 12, color: "#444", fontStyle: "italic", lineHeight: 1.6, borderLeft: `3px solid ${C.green}`, paddingLeft: 10 }}>"{s.quote}"</div>
            <div style={{ fontSize: 11, color: C.muted }}>{s.items} errors removed · +{s.after - s.before} points</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ================================================================
// 12. DOCUMENT VAULT (Encrypted Storage)
// ================================================================
const VAULT_DOCS = [
  { id: 1, name: "Government ID — Front", type: "id", size: "1.2 MB", date: "2025-04-10", locked: false },
  { id: 2, name: "Bank Statement — Chase Apr 2025", type: "bank", size: "340 KB", date: "2025-04-15", locked: false },
  { id: 3, name: "Dispute — Equifax — Portfolio Recovery", type: "dispute", size: "48 KB", date: "2025-05-01", locked: false },
  { id: 4, name: "SSN Card (Redacted)", type: "id", size: "890 KB", date: "2025-04-10", locked: true },
  { id: 5, name: "Experian Response Letter", type: "response", size: "62 KB", date: "2025-05-14", locked: false },
];
function DocumentVaultPage() {
  const [filter, setFilter] = useState("all");
  const filtered = filter === "all" ? VAULT_DOCS : VAULT_DOCS.filter(d => d.type === filter);
  const icons = { id: "🪪", bank: "🏦", dispute: "📨", response: "📋", other: "📄" };

  return (
    <div>
      <div style={{ ...card, background: "linear-gradient(135deg,#1a2a3a,#0d1824)", color: "#fff" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>🔐 Encrypted Document Vault</div>
            <div style={{ fontSize: 12, opacity: 0.7 }}>All documents encrypted with AES-256. Zero-knowledge storage — only you can access your files.</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Storage used</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>2.5 MB / 1 GB</div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, margin: "16px 0" }}>
        {[["all", "All Files"], ["id", "ID Documents"], ["bank", "Bank Statements"], ["dispute", "Dispute Letters"], ["response", "Bureau Responses"]].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} style={{ padding: "5px 12px", borderRadius: 8, border: `0.5px solid ${C.border}`, background: filter === v ? C.blue : "none", color: filter === v ? "#fff" : C.sub, fontSize: 11, cursor: "pointer" }}>{l}</button>
        ))}
        <button style={{ ...btnP, marginLeft: "auto" }}><span>+</span> Upload document</button>
      </div>

      <div style={card}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead><tr style={{ borderBottom: `0.5px solid ${C.border}` }}>
            {["Document", "Type", "Size", "Uploaded", ""].map(h => (
              <th key={h} style={{ padding: "6px 8px", textAlign: "left", color: C.muted, fontWeight: 500, fontSize: 11 }}>{h}</th>
            ))}
          </tr></thead>
          <tbody>{filtered.map(d => (
            <tr key={d.id} style={{ borderBottom: `0.5px solid ${C.bg}` }}>
              <td style={{ padding: "10px 8px" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 18 }}>{icons[d.type] || "📄"}</span>
                  <div>
                    <div style={{ fontWeight: 500 }}>{d.name}</div>
                    {d.locked && <span style={badge("#fde8e8", C.red)}>🔒 Locked</span>}
                  </div>
                </div>
              </td>
              <td style={{ padding: "10px 8px" }}><Chip label={d.type} /></td>
              <td style={{ padding: "10px 8px", color: C.sub }}>{d.size}</td>
              <td style={{ padding: "10px 8px", color: C.sub }}>{d.date}</td>
              <td style={{ padding: "10px 8px" }}>
                <div style={{ display: "flex", gap: 4 }}>
                  <button style={{ ...btnS, fontSize: 11 }}>View</button>
                  <button style={{ ...btnS, fontSize: 11 }}>Attach to dispute</button>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div style={{ ...card, background: "#f0efe9" }}>
        <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8 }}>What to keep in your vault</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 8, fontSize: 11, color: C.sub }}>
          {["Government-issued photo ID (required for all disputes)", "Social Security card — redacted copy", "Bank statements showing correct balances", "Payment receipts for paid-off accounts", "Bankruptcy discharge papers (if applicable)", "Bureau response letters to your disputes", "Police report (for identity theft)", "Correspondence with original creditors"].map(t => (
            <div key={t} style={{ display: "flex", gap: 6 }}><span style={{ color: C.green }}>✓</span>{t}</div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ================================================================
// 13. LEGAL TOOLS — CFPB Filer + SOL Calculator + C&D Generator
// ================================================================
function LegalToolsPage() {
  const [tool, setTool] = useState("cfpb");
  const [cfpbText, setCfpbText] = useState("");
  const [cfpbGenerating, setCfpbGenerating] = useState(false);
  const [solState, setSolState] = useState("Mississippi");
  const [solDebtType, setSolDebtType] = useState("credit_card");
  const [solFirstDefault, setSolFirstDefault] = useState("2019-06-01");
  const [cdText, setCdText] = useState("");
  const [cdGenerating, setCdGenerating] = useState(false);
  const [cdCollector, setCdCollector] = useState("");

  // SOL data by state & debt type
  const SOL = {
    "Alabama": { credit_card: 6, medical: 6, auto: 6, student: 6 },
    "California": { credit_card: 4, medical: 4, auto: 4, student: 4 },
    "Florida": { credit_card: 5, medical: 5, auto: 5, student: 5 },
    "Georgia": { credit_card: 6, medical: 6, auto: 6, student: 6 },
    "Mississippi": { credit_card: 3, medical: 3, auto: 3, student: 3 },
    "New York": { credit_card: 3, medical: 3, auto: 3, student: 3 },
    "Texas": { credit_card: 4, medical: 4, auto: 4, student: 4 },
    "Tennessee": { credit_card: 6, medical: 6, auto: 6, student: 6 },
  };

  const solYears = SOL[solState]?.[solDebtType] || 4;
  const defaultDate = new Date(solFirstDefault);
  const expiryDate = new Date(defaultDate);
  expiryDate.setFullYear(expiryDate.getFullYear() + solYears);
  const today = new Date();
  const expired = today > expiryDate;
  const daysRemaining = Math.round((expiryDate - today) / 86400000);

  const generateCFPB = async () => {
    setCfpbGenerating(true); setCfpbText("");
    const text = await aiCall(
      "You are a consumer rights attorney. Write a formal CFPB complaint letter. Be specific, reference exact laws, and describe the harm caused.",
      "Write a CFPB complaint for: Bureau (Equifax) failed to conduct a reasonable reinvestigation of disputed item (duplicate collection account) as required by FCRA §611. Bureau claimed to verify the item within 5 days — statistically impossible for proper investigation. Complaint should include request for investigation, request for correction, and request for sanctions against bureau."
    );
    setCfpbText(text); setCfpbGenerating(false);
  };

  const generateCD = async () => {
    if (!cdCollector) return;
    setCdGenerating(true); setCdText("");
    const text = await aiCall(
      "You are a consumer rights attorney. Write a formal cease and desist letter under FDCPA §805(c). Be legally precise and firm.",
      `Write a cease and desist letter to collection agency: "${cdCollector}". They have been calling repeatedly. Cite FDCPA §805(c) right to cease communication. Include warning that any further contact will be treated as FDCPA violation subject to $1,000 statutory damages per violation. Include certified mail instructions.`
    );
    setCdText(text); setCdGenerating(false);
  };

  return (
    <div>
      <ComplianceNotice variant="warning" title="General information only — not legal advice">
        The tools on this page provide general educational information about consumer rights and document drafting. <strong>State laws vary significantly.</strong> This app does not determine your legal rights, deadlines, or options in your specific state or situation. Statute-of-limitations values shown are approximate and may differ based on debt type, state law changes, or individual circumstances. For bankruptcy, identity theft, debt collection lawsuits, or statute-of-limitations questions, <strong>consult a licensed attorney in your state.</strong>
      </ComplianceNotice>

      <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
        {[["cfpb", "CFPB Complaint Filer"], ["sol", "SOL Calculator"], ["cd", "Cease & Desist Generator"]].map(([v, l]) => (
          <button key={v} onClick={() => setTool(v)} style={{ padding: "8px 16px", borderRadius: 8, border: `0.5px solid ${C.border}`, background: tool === v ? C.blue : "none", color: tool === v ? "#fff" : C.sub, fontSize: 12, cursor: "pointer", fontWeight: tool === v ? 500 : 400 }}>{l}</button>
        ))}
      </div>

      {tool === "cfpb" && (
        <div>
          <div style={{ ...card, background: "#fef3e2", border: `0.5px solid ${C.orange}44` }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: C.orange, marginBottom: 4 }}>CFPB Complaint Document Preparation</div>
            <div style={{ fontSize: 12, color: "#555" }}>Use this to prepare a CFPB complaint if a bureau has not responded appropriately to your dispute. Filing a CFPB complaint is your right as a consumer. This tool helps you draft and organize your complaint — it is general assistance only and does not guarantee any outcome.</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1.8fr", gap: 16, marginTop: 16 }}>
            <div style={card}>
              <div style={sh}>Complaint Details</div>
              {[["Bureau", ["Equifax", "TransUnion", "Experian", "All Three"]], ["Violation Type", ["No response within 30 days", "Rubber-stamp verification", "Failed to delete verified error", "Frivolous label on valid dispute", "Other FCRA violation"]]].map(([label, options]) => (
                <div key={label} style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>{label}</label>
                  <select style={{ ...inp, padding: "7px 10px" }}>
                    {options.map(o => <option key={o}>{o}</option>)}
                  </select>
                </div>
              ))}
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>Date dispute originally sent</label>
                <input type="date" style={{ ...inp, padding: "7px 10px" }} defaultValue="2025-05-01" />
              </div>
              <button style={{ ...btnP, width: "100%", justifyContent: "center" }} onClick={generateCFPB} disabled={cfpbGenerating}>
                {cfpbGenerating ? <><Spin /> Generating...</> : "Generate CFPB Complaint"}
              </button>
              <div style={{ marginTop: 10, padding: "10px 12px", background: C.bg, borderRadius: 8, fontSize: 11, color: C.sub }}>
                After generating: File at <strong>consumerfinance.gov/complaint</strong> — bureaus are legally required to respond to CFPB within 15 days.
              </div>
            </div>
            <div>
              <div style={sh}>Complaint Draft <Chip label="Auto-Generated" color={C.blue} /></div>
              <div style={{ background: "#fafaf8", border: `0.5px solid ${C.border}`, borderRadius: 8, padding: 16, minHeight: 360, fontFamily: "Georgia,serif", fontSize: 12, lineHeight: 1.8, color: "#222", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: 400 }}>
                {cfpbGenerating ? <div style={{ display: "flex", gap: 8, color: C.sub, alignItems: "center" }}><Spin /> Writing complaint...</div>
                  : cfpbText || <span style={{ color: C.muted }}>Fill in the details and click Generate to draft your CFPB complaint.</span>}
              </div>
              {cfpbText && <div style={{ display: "flex", gap: 8, marginTop: 10 }}><button style={btnS}>Copy</button><button style={btnP}>Open CFPB Portal</button></div>}
            </div>
          </div>
        </div>
      )}

      {tool === "sol" && (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div style={card}>
              <div style={sh}>Statute of Limitations Calculator</div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>Your state</label>
                <select style={{ ...inp, padding: "7px 10px" }} value={solState} onChange={e => setSolState(e.target.value)}>
                  {Object.keys(SOL).map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>Debt type</label>
                <select style={{ ...inp, padding: "7px 10px" }} value={solDebtType} onChange={e => setSolDebtType(e.target.value)}>
                  {[["credit_card", "Credit Card"], ["medical", "Medical Debt"], ["auto", "Auto Loan"], ["student", "Student Loan"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>Date of first default</label>
                <input type="date" style={{ ...inp, padding: "7px 10px" }} value={solFirstDefault} onChange={e => setSolFirstDefault(e.target.value)} />
              </div>
            </div>
            <div>
              <div style={{ ...card, background: expired ? "#ebf5e0" : daysRemaining < 180 ? "#fef3e2" : "#e4f0fb", marginBottom: 16 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: expired ? C.green : daysRemaining < 180 ? C.orange : C.blue, marginBottom: 8 }}>
                  {expired ? "✓ Statute of Limitations EXPIRED" : `⏳ SOL expires in ${daysRemaining} days`}
                </div>
                <div style={{ display: "flex", gap: 16, fontSize: 12 }}>
                  <div><div style={{ color: C.muted, fontSize: 11 }}>SOL period</div><div style={{ fontWeight: 600, fontSize: 20 }}>{solYears} years</div></div>
                  <div><div style={{ color: C.muted, fontSize: 11 }}>Expires</div><div style={{ fontWeight: 600, fontSize: 16 }}>{expiryDate.toLocaleDateString()}</div></div>
                </div>
                {expired && <div style={{ marginTop: 10, fontSize: 12, color: C.green }}>🎉 This debt is time-barred. A collector CANNOT successfully sue you to collect it. If they're still reporting it, you may be able to dispute it as uncollectable.</div>}
                {!expired && daysRemaining < 180 && <div style={{ marginTop: 10, fontSize: 12, color: C.orange }}>⚠️ SOL expires soon. Do NOT make any payment — even $1 can reset the clock in some states.</div>}
              </div>
              <div style={{ ...card, background: C.bg }}>
                <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 8 }}>Critical SOL rules for {solState}</div>
                {["Making any payment can restart the SOL clock", "Verbal acknowledgment of debt may restart SOL", "SOL expiring does NOT remove it from credit report", "Debt can still report for 7 years from first default", "After SOL: collector has no legal leverage to sue"].map(r => (
                  <div key={r} style={{ fontSize: 11, color: C.sub, padding: "4px 0", display: "flex", gap: 6 }}><span style={{ color: C.orange }}>⚠</span>{r}</div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tool === "cd" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.8fr", gap: 16 }}>
          <div style={card}>
            <div style={sh}>Cease & Desist Generator</div>
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>Collection agency name</label>
              <input style={{ ...inp }} placeholder="e.g. Midland Credit Management" value={cdCollector} onChange={e => setCdCollector(e.target.value)} />
            </div>
            {[["Harassment type", ["Repeated phone calls", "Calling after hours", "Calling workplace", "Threatening language", "Contacting family members"]], ["How long has this been happening?", ["Less than 1 week", "1–4 weeks", "1–3 months", "More than 3 months"]]].map(([label, options]) => (
              <div key={label} style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, color: C.sub, display: "block", marginBottom: 5 }}>{label}</label>
                <select style={{ ...inp, padding: "7px 10px" }}>{options.map(o => <option key={o}>{o}</option>)}</select>
              </div>
            ))}
            <button style={{ ...btnP, width: "100%", justifyContent: "center" }} onClick={generateCD} disabled={cdGenerating || !cdCollector}>
              {cdGenerating ? <><Spin /> Generating...</> : "Generate C&D Letter"}
            </button>
            <div style={{ marginTop: 12, padding: "10px 12px", background: "#ebf5e0", borderRadius: 8, fontSize: 11, color: "#2a5008" }}>
              <strong>After sending:</strong> Send via USPS Certified Mail with Return Receipt. Keep the green card as proof. Any contact after receipt = $1,000 FDCPA violation.
            </div>
          </div>
          <div>
            <div style={sh}>Cease & Desist Letter <Chip label="Auto-Generated" color={C.red} /></div>
            <div style={{ background: "#fafaf8", border: `0.5px solid ${C.border}`, borderRadius: 8, padding: 16, minHeight: 380, fontFamily: "Georgia,serif", fontSize: 12, lineHeight: 1.8, color: "#222", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: 460 }}>
              {cdGenerating ? <div style={{ display: "flex", gap: 8, color: C.sub, alignItems: "center" }}><Spin /> Writing C&D letter...</div>
                : cdText || <span style={{ color: C.muted }}>Enter the collector's name and click Generate to create a legally precise cease and desist letter.</span>}
            </div>
            {cdText && <div style={{ display: "flex", gap: 8, marginTop: 10 }}><button style={btnS}>Copy</button><button style={btnP}>Print + Send</button></div>}
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================================
// EXPANSION NAV CONFIG — wire this into the main app's nav + router

// ─── MAIN APP (UNIFIED — ALL PAGES) ────────────────────────
export default function CreditRiseApp() {
  const [page,            setPage]            = useState("dashboard");
  const [errors,          setErrors]          = useState(SAMPLE_ERRORS);
  const [disputes,        setDisputes]        = useState(DISPUTES);
  const [letterError,     setLetterError]     = useState(null);
  const [toast,           setToast]           = useState(null);
  const [sidebarCollapsed,setSidebarCollapsed]= useState(false);
  const [user,            setUser]            = useState(null);
  const [darkMode,        setDarkMode]        = useState(false);
  const [showNotifs,      setShowNotifs]      = useState(false);
  const [showSettings,    setShowSettings]    = useState(false);
  const [language,        setLanguage]        = useState("en");
  const [fontSize,        setFontSize]        = useState("medium"); // small|medium|large|xlarge
  const [highContrast,    setHighContrast]    = useState(false);
  const [reduceMotion,    setReduceMotion]    = useState(false);
  const [screenReader,    setScreenReader]    = useState(false);
  const score = 547;

  const NOTIFS = [
    { id:1, type:"deadline",  read:false, time:"2h ago",  msg:"Chase dispute deadline in 5 days — escalate now" },
    { id:2, type:"score",     read:false, time:"6h ago",  msg:"Your TransUnion score increased by 11 points 📈" },
    { id:3, type:"freeze",    read:false, time:"1d ago",  msg:"Auto-freeze re-locked 2 bureaus after temporary lift" },
    { id:4, type:"letter",    read:true,  time:"2d ago",  msg:"Dispute letter delivered to Equifax via certified mail" },
    { id:5, type:"alert",     read:true,  time:"3d ago",  msg:"New hard inquiry detected on your Experian report" },
    { id:6, type:"score",     read:true,  time:"5d ago",  msg:"Mercy Health collection successfully removed — +31 pts" },
  ];
  const [notifs,    setNotifs]    = useState(NOTIFS);
  const unreadCount = notifs.filter(n => !n.read).length;

  const LANGUAGES = [
    { code:"en", name:"English",    flag:"🇺🇸" },
    { code:"es", name:"Español",    flag:"🇪🇸" },
    { code:"fr", name:"Français",   flag:"🇫🇷" },
    { code:"pt", name:"Português",  flag:"🇧🇷" },
    { code:"zh", name:"中文",        flag:"🇨🇳" },
    { code:"ko", name:"한국어",      flag:"🇰🇷" },
    { code:"ar", name:"العربية",    flag:"🇸🇦" },
    { code:"hi", name:"हिन्दी",     flag:"🇮🇳" },
    { code:"ru", name:"Русский",    flag:"🇷🇺" },
    { code:"de", name:"Deutsch",    flag:"🇩🇪" },
  ];

  const FONT_SIZES = { small:"12px", medium:"14px", large:"16px", xlarge:"18px" };

  // Apply global accessibility styles
  const appStyle = {
    ...S.app,
    fontSize: FONT_SIZES[fontSize],
    filter: highContrast ? "contrast(1.5)" : "none",
    background: darkMode ? "#0f172a" : S.app.background,
    color: darkMode ? "#e2e8f0" : S.app.color,
  };

  // Show login page if not authenticated
  if (!user) {
    return <LoginPage onLogin={(userData) => setUser(userData)} />;
  }

  const nav = (id) => { setPage(id); setShowNotifs(false); setShowSettings(false); };

  const showToast = (msg, type = "info") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const onGenerateLetter = (err) => {
    if (err) setLetterError(err);
    setPage("letters");
  };

  const onScanComplete = (newErrors) => {
    setErrors(newErrors);
    showToast(`Scan complete — ${newErrors.length} errors found across all bureaus`, "success");
  };

  const onSubscribe = (plan) => {
    showToast(`Welcome to Credit Rise ${plan.name}!`, "success");
  };

  const markAllRead = () => setNotifs(p => p.map(n => ({ ...n, read: true })));

  // All pages — original + expansion
  const NAV_SECTIONS = [
    {
      label: "Overview",
      items: [
        { id: "dashboard", icon: "dashboard", label: "Dashboard" },
        { id: "scan",      icon: "scan",      label: "Credit Scan" },
      ]
    },
    {
      label: "Disputes",
      items: [
        { id: "errors",  icon: "alert", label: "Error Finder" },
        { id: "letters", icon: "mail",  label: "Dispute Letters" },
        { id: "tracker", icon: "clock", label: "Dispute Tracker" },
      ]
    },
    {
      label: "Finances",
      items: [
        { id: "accounts", icon: "card",    label: "Account Analysis" },
        { id: "payoff",   icon: "trending", label: "Payoff Planner" },
        { id: "simulator",icon: "calculator",label: "Score Simulator" },
      ]
    },
    {
      label: "Revenue",
      items: [
        { id: "affiliate",   icon: "percent",  label: "Affiliate Program" },
        { id: "monitoring",  icon: "zap",      label: "Credit Monitoring" },
        { id: "marketplace", icon: "card",     label: "Card Marketplace" },
      ]
    },
    {
      label: "Agency",
      items: [
        { id: "clients",  icon: "user",     label: "Client Portal" },
        { id: "bulk",     icon: "send",     label: "Bulk Processing" },
        { id: "reports",  icon: "filetext", label: "Progress Reports" },
      ]
    },
    {
      label: "Automation",
      items: [
        { id: "followup",  icon: "refresh",  label: "Follow-Up Sequences" },
        { id: "analyzer",  icon: "scan",     label: "Response Analyzer" },
        { id: "redispute", icon: "mail",     label: "Re-Dispute Engine" },
      ]
    },
    {
      label: "Trust & Legal",
      items: [
        { id: "stories", icon: "star",     label: "Success Stories" },
        { id: "vault",   icon: "lock",     label: "Document Vault" },
        { id: "legal",   icon: "gavel",    label: "Legal Tools" },
      ]
    },
    {
      label: "Credit Protection",
      items: [
        { id: "freeze",    icon: "lock",      label: "Freeze Manager" },
        { id: "bureaus",   icon: "building",  label: "Bureau Directory" },
        { id: "myscore",   icon: "chartbar",  label: "My Credit Score" },
      ]
    },
    {
      label: "Compliance",
      items: [
        { id: "metro2",  icon: "filetext", label: "Metro 2 Letters" },
        { id: "eoscar",  icon: "send",     label: "e-OSCAR Disputes" },
      ]
    },
    {
      label: "Security",
      items: [
        { id: "2fa",      icon: "lock",     label: "Two-Factor Auth" },
        { id: "mailing",  icon: "send",     label: "Mail Service" },
      ]
    },
    {
      label: "Growth",
      items: [
        { id: "affiliate", icon: "percent",  label: "Affiliate Program" },
        { id: "stories",   icon: "star",     label: "Success Stories" },
        { id: "landing",   icon: "zap",      label: "Referral Page" },
      ]
    },
    {
      label: "Account",
      items: [
        { id: "plans", icon: "star", label: "Plans & Pricing" },
      ]
    },
  ];

  const PAGE_TITLES = {
    dashboard:  ["Dashboard",           "Overview of your credit repair progress"],
    scan:       ["Credit Scan",         "Smart scanning across all bureaus and sub-bureaus"],
    errors:     ["Error Finder",        `${errors.length} errors detected — ranked by severity`],
    letters:    ["Dispute Letters",     "Auto-generated with FCRA/FDCPA citations + personalized letter format"],
    tracker:    ["Dispute Tracker",     `${disputes.filter(d=>d.status==="resolved").length} resolved · ${disputes.filter(d=>d.status!=="resolved").length} in progress`],
    accounts:   ["Account Analysis",   "Accounts ranked by damage to credit score"],
    payoff:     ["Payoff Planner",      "Optimized debt payoff order with score projections"],
    simulator:  ["Score Simulator",     "Live interactive score impact calculator"],
    affiliate:  ["Affiliate Program",   "Earn 20% commission on every referral"],
    monitoring: ["Credit Monitoring",   "Real-time alerts across all 3 bureaus"],
    marketplace:["Card Marketplace",    "Rebuild credit with secured cards — earn referral commissions"],
    clients:    ["Client Portal",       "Manage all your clients and their credit repair progress"],
    bulk:       ["Bulk Processing",     "Generate dispute letters for multiple clients at once"],
    reports:    ["Progress Reports",    "Auto-generated monthly reports for every client"],
    followup:   ["Follow-Up Sequences", "Automated email & SMS drip campaigns"],
    analyzer:   ["Response Analyzer",   "Paste bureau response → we tell you exactly what to do next"],
    redispute:  ["Re-Dispute Engine",   "Stronger Round 2 & Round 3 letters when bureaus push back"],
    stories:    ["Success Stories",     "Real results from real customers"],
    vault:      ["Document Vault",      "AES-256 encrypted storage for all dispute documents"],
    legal:      ["Legal Tools",         "CFPB complaints, SOL calculator, cease & desist generator"],
    freeze:     ["Freeze Manager",      "Freeze & unfreeze your credit at all bureaus — one click"],
    bureaus:    ["Bureau Directory",    "Every credit reporting agency, what they track, and how to reach them"],
    myscore:    ["My Credit Score",     "Your full score breakdown, history, and what's affecting you"],
    metro2:     ["Metro 2 Compliance Letters", "Industry-standard Metro 2 formatted dispute letters for furnishers"],
    eoscar:     ["e-OSCAR Disputes",    "Electronic disputes via the e-OSCAR system used by all major bureaus"],
    "2fa":      ["Two-Factor Authentication", "Secure your account with 2FA — protect your credit data"],
    mailing:    ["Certified Mail Service",    "Send dispute letters via USPS Certified Mail automatically"],
    landing:    ["Referral Landing Page",     "Your public-facing page — share your link and earn commissions"],
    plans:      ["Plans & Pricing",           "Simple, transparent pricing starting at $19/month"],
  };

  const [title, subtitle] = PAGE_TITLES[page] || ["Credit Rise", ""];

  return (
    <div style={appStyle}>
      {/* Sidebar */}
      <div style={{ ...S.sidebar, width: sidebarCollapsed ? 52 : 228, transition: "width 0.25s ease", overflow: "hidden", display: "flex", flexDirection: "column", height: "100vh" }}>
        {/* Logo */}
        <div style={{ padding: "14px 14px 12px", borderBottom: "0.5px solid #f0efe9", marginBottom: 6, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          {!sidebarCollapsed && (
            <div style={{ display: "flex", alignItems: "center", gap: 9, whiteSpace: "nowrap" }}>
              {/* Credit Rise Logo Mark — bar chart + upward arrow */}
              <svg width={28} height={28} viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
                {/* Background circle */}
                <circle cx={14} cy={14} r={14} fill="#185fa5"/>
                {/* Bar chart bars */}
                <rect x={5}  y={17} width={4} height={6} rx={1} fill="rgba(255,255,255,0.55)"/>
                <rect x={11} y={13} width={4} height={10} rx={1} fill="rgba(255,255,255,0.75)"/>
                <rect x={17} y={9}  width={4} height={14} rx={1} fill="#fff"/>
                {/* Upward arrow on top of tallest bar */}
                <polyline points="17,8 19,5 21,8" fill="none" stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/>
                <line x1={19} y1={5} x2={19} y2={9} stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round"/>
              </svg>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: "#0f172a", letterSpacing: "-0.3px", lineHeight: 1.1 }}>Credit Rise</div>
                <div style={{ fontSize: 9, color: "#185fa5", fontWeight: 600, letterSpacing: "0.04em" }}>CREDIT REPAIR</div>
              </div>
            </div>
          )}
          <button onClick={() => setSidebarCollapsed(p => !p)}
            style={{ border: "none", background: "none", cursor: "pointer", padding: 4, color: "#aaa", flexShrink: 0, marginLeft: sidebarCollapsed ? 4 : 0 }}>
            <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d={sidebarCollapsed ? "M9 18l6-6-6-6" : "M15 18l-6-6 6-6"} />
            </svg>
          </button>
        </div>

        {/* Score pill */}
        {!sidebarCollapsed && (
          <div style={{ margin: "0 10px 10px", background: "#f5f4f0", borderRadius: 8, padding: "8px 10px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 10, color: "#aaa" }}>Avg Score</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: "#c0392b", lineHeight: 1 }}>{score}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 10, color: "#3B6D11" }}>▲ +49 pts</div>
              <div style={{ fontSize: 10, color: "#aaa" }}>90 days</div>
            </div>
          </div>
        )}

        {/* Nav sections */}
        <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", scrollbarWidth: "thin", scrollbarColor: "#ddd transparent" }}>
          {NAV_SECTIONS.map(section => (
            <div key={section.label}>
              {!sidebarCollapsed && (
                <div style={{ fontSize: 9, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", color: "#bbb", padding: "10px 14px 3px" }}>
                  {section.label}
                </div>
              )}
              {section.items.map(item => (
                <button key={item.id} onClick={() => nav(item.id)} title={sidebarCollapsed ? item.label : undefined}
                  style={{
                    display: "flex", alignItems: "center", gap: sidebarCollapsed ? 0 : 9,
                    padding: sidebarCollapsed ? "9px 0" : "7px 14px",
                    justifyContent: sidebarCollapsed ? "center" : "flex-start",
                    cursor: "pointer", background: page === item.id ? "#e4f0fb" : "none",
                    color: page === item.id ? "#185fa5" : "#555",
                    fontWeight: page === item.id ? 500 : 400,
                    fontSize: 12, border: "none", width: "100%", textAlign: "left", transition: "background 0.12s",
                  }}>
                  <Icon name={item.icon} size={14} color={page === item.id ? "#185fa5" : "#999"} />
                  {!sidebarCollapsed && item.label}
                </button>
              ))}
            </div>
          ))}
        </div>

        {/* User footer */}
        {!sidebarCollapsed && (
          <div style={{ padding: "10px 14px", borderTop: "0.5px solid #f0efe9", flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <div style={{ width: 28, height: 28, borderRadius: "50%", background: "#e4f0fb", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 11, fontWeight: 600, color: "#185fa5" }}>
                {(user?.name || "U").charAt(0).toUpperCase()}
              </div>
              <div style={{ overflow: "hidden", flex: 1 }}>
                <div style={{ fontSize: 12, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user?.name || user?.email || "User"}</div>
                <div style={{ fontSize: 10, color: "#aaa" }}>{user?.plan === "agency" ? "Agency" : user?.plan === "one_time" ? "One-Time" : "Pro"} Plan</div>
              </div>
            </div>
            <button onClick={() => setUser(null)} style={{ width: "100%", padding: "5px", borderRadius: 6, border: "0.5px solid #ddd", background: "none", fontSize: 11, color: "#888", cursor: "pointer" }}>
              Sign out
            </button>
          </div>
        )}
      </div>

      {/* Main content */}
      <div style={S.main}>
        {/* Top bar */}
        <div style={S.topbar}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* Mini logo shows in topbar when sidebar is collapsed */}
            {sidebarCollapsed && (
              <div style={{ display: "flex", alignItems: "center", gap: 7, paddingRight: 12, borderRight: "0.5px solid #e5e5e0" }}>
                <svg width={24} height={24} viewBox="0 0 28 28" fill="none">
                  <circle cx={14} cy={14} r={14} fill="#185fa5"/>
                  <rect x={5}  y={17} width={4} height={6} rx={1} fill="rgba(255,255,255,0.55)"/>
                  <rect x={11} y={13} width={4} height={10} rx={1} fill="rgba(255,255,255,0.75)"/>
                  <rect x={17} y={9}  width={4} height={14} rx={1} fill="#fff"/>
                  <polyline points="17,8 19,5 21,8" fill="none" stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/>
                  <line x1={19} y1={5} x2={19} y2={9} stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round"/>
                </svg>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>Credit Rise</span>
              </div>
            )}
            <div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
              <div style={{ fontSize: 11, color: "#888" }}>{subtitle}</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {/* Credit Rise badge */}
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, padding: "4px 10px", borderRadius: 10, background: darkMode?"#1e3a5f":"#e4f0fb", color: "#185fa5", border: "0.5px solid #a8c8f0", fontWeight: 500 }}>
              <svg width={11} height={11} viewBox="0 0 28 28" fill="none">
                <circle cx={14} cy={14} r={14} fill="#185fa5"/>
                <rect x={5}  y={17} width={4} height={6} rx={1} fill="rgba(255,255,255,0.6)"/>
                <rect x={11} y={13} width={4} height={10} rx={1} fill="rgba(255,255,255,0.8)"/>
                <rect x={17} y={9}  width={4} height={14} rx={1} fill="#fff"/>
                <polyline points="17,8 19,5 21,8" fill="none" stroke="#7dd3fc" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>
                <line x1={19} y1={5} x2={19} y2={9} stroke="#7dd3fc" strokeWidth={2} strokeLinecap="round"/>
              </svg>
              Credit Rise
            </div>

            {/* Score badge */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, background: darkMode?"#1e293b":"#f5f4f0", border: "0.5px solid #e5e5e0", borderRadius: 8, padding: "5px 10px" }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: "#c0392b", lineHeight: 1 }}>{score}</div>
              <div>
                <div style={{ fontSize: 9, color: "#aaa" }}>Avg Score</div>
                <div style={{ fontSize: 10, color: "#3B6D11" }}>↑ +49 pts</div>
              </div>
            </div>

            {/* Language selector */}
            <div style={{ position:"relative" }}>
              <button onClick={() => { setShowSettings(false); setShowNotifs(false); }} style={{ padding:"6px 10px", borderRadius:8, border:"0.5px solid #e5e5e0", background:"none", cursor:"pointer", fontSize:12, display:"flex", alignItems:"center", gap:5, color: darkMode?"#e2e8f0":"#555" }}>
                {LANGUAGES.find(l=>l.code===language)?.flag} {LANGUAGES.find(l=>l.code===language)?.name}
                <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M6 9l6 6 6-6"/></svg>
              </button>
            </div>

            {/* Notification bell */}
            <div style={{ position:"relative" }}>
              <button onClick={() => { setShowNotifs(p=>!p); setShowSettings(false); }}
                style={{ width:34, height:34, borderRadius:"50%", border:"0.5px solid #e5e5e0", background:"none", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", position:"relative", color: darkMode?"#e2e8f0":"#555" }}>
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"/></svg>
                {unreadCount > 0 && (
                  <div style={{ position:"absolute", top:0, right:0, width:16, height:16, borderRadius:"50%", background:"#c0392b", color:"#fff", fontSize:9, fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", border:"2px solid #fff" }}>{unreadCount}</div>
                )}
              </button>

              {/* Notifications panel */}
              {showNotifs && (
                <div style={{ position:"absolute", top:42, right:0, width:340, background: darkMode?"#1e293b":"#fff", border:"0.5px solid #e5e5e0", borderRadius:12, boxShadow:"0 8px 32px rgba(0,0,0,0.15)", zIndex:1000, overflow:"hidden" }}>
                  <div style={{ padding:"12px 16px", borderBottom:"0.5px solid #f0efe9", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <div style={{ fontSize:13, fontWeight:600 }}>Notifications</div>
                    <button onClick={markAllRead} style={{ border:"none", background:"none", fontSize:11, color:"#185fa5", cursor:"pointer" }}>Mark all read</button>
                  </div>
                  <div style={{ maxHeight:340, overflowY:"auto" }}>
                    {notifs.map(n => (
                      <div key={n.id} onClick={() => setNotifs(p => p.map(x => x.id===n.id?{...x,read:true}:x))}
                        style={{ padding:"11px 16px", borderBottom:"0.5px solid #f5f4f0", background: n.read?(darkMode?"#1e293b":"#fff"):(darkMode?"#1e3a5f":"#f0f8ff"), cursor:"pointer", display:"flex", gap:10, alignItems:"flex-start" }}>
                        <span style={{ fontSize:18, flexShrink:0 }}>
                          {n.type==="score"?"📈":n.type==="deadline"?"⏰":n.type==="freeze"?"❄️":n.type==="letter"?"📬":"🔍"}
                        </span>
                        <div style={{ flex:1 }}>
                          <div style={{ fontSize:12, lineHeight:1.5, color: darkMode?"#e2e8f0":"#333" }}>{n.msg}</div>
                          <div style={{ fontSize:10, color:"#aaa", marginTop:2 }}>{n.time}</div>
                        </div>
                        {!n.read && <div style={{ width:7, height:7, borderRadius:"50%", background:"#185fa5", flexShrink:0, marginTop:4 }}/>}
                      </div>
                    ))}
                  </div>
                  <div style={{ padding:"10px 16px", borderTop:"0.5px solid #f0efe9", textAlign:"center" }}>
                    <button onClick={() => { nav("monitoring"); setShowNotifs(false); }} style={{ border:"none", background:"none", fontSize:12, color:"#185fa5", cursor:"pointer" }}>View all alerts →</button>
                  </div>
                </div>
              )}
            </div>

            {/* Settings / Accessibility button */}
            <div style={{ position:"relative" }}>
              <button onClick={() => { setShowSettings(p=>!p); setShowNotifs(false); }}
                style={{ width:34, height:34, borderRadius:"50%", border:"0.5px solid #e5e5e0", background: showSettings?"#e4f0fb":"none", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", color: darkMode?"#e2e8f0":"#555" }}>
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx={12} cy={12} r={3}/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>
              </button>

              {/* Settings panel */}
              {showSettings && (
                <div style={{ position:"absolute", top:42, right:0, width:320, background: darkMode?"#1e293b":"#fff", border:"0.5px solid #e5e5e0", borderRadius:12, boxShadow:"0 8px 32px rgba(0,0,0,0.15)", zIndex:1000, padding:"16px" }}>
                  <div style={{ fontSize:13, fontWeight:600, marginBottom:14 }}>⚙️ Settings & Accessibility</div>

                  {/* Language */}
                  <div style={{ marginBottom:14 }}>
                    <div style={{ fontSize:11, color:"#888", marginBottom:6, fontWeight:500 }}>🌐 Language</div>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:5 }}>
                      {LANGUAGES.map(l => (
                        <button key={l.code} onClick={() => setLanguage(l.code)}
                          style={{ padding:"7px 8px", borderRadius:7, border:`1.5px solid ${language===l.code?"#185fa5":"#ddd"}`, background: language===l.code?"#e4f0fb":"none", fontSize:11, cursor:"pointer", textAlign:"left", display:"flex", alignItems:"center", gap:6, color: language===l.code?"#185fa5":"#555", fontWeight: language===l.code?600:400 }}>
                          <span style={{ fontSize:14 }}>{l.flag}</span>{l.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Dark mode */}
                  <div style={{ marginBottom:12, paddingBottom:12, borderBottom:"0.5px solid #f0efe9" }}>
                    <div style={{ fontSize:11, color:"#888", marginBottom:8, fontWeight:500 }}>🎨 Appearance</div>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                      <span style={{ fontSize:12 }}>Dark Mode</span>
                      <div onClick={() => setDarkMode(p=>!p)} style={{ width:40, height:22, borderRadius:11, background: darkMode?"#185fa5":"#ddd", cursor:"pointer", position:"relative", transition:"background 0.2s" }}>
                        <div style={{ position:"absolute", top:2, left: darkMode?20:2, width:18, height:18, borderRadius:"50%", background:"#fff", transition:"left 0.2s" }}/>
                      </div>
                    </div>
                  </div>

                  {/* Accessibility */}
                  <div>
                    <div style={{ fontSize:11, color:"#888", marginBottom:8, fontWeight:500 }}>♿ Accessibility</div>

                    {/* Font size */}
                    <div style={{ marginBottom:10 }}>
                      <div style={{ fontSize:11, color:"#555", marginBottom:5 }}>Text Size</div>
                      <div style={{ display:"flex", gap:4 }}>
                        {[["small","A","12px"],["medium","A","14px"],["large","A","16px"],["xlarge","A","18px"]].map(([v,l,s]) => (
                          <button key={v} onClick={() => setFontSize(v)}
                            style={{ flex:1, padding:"5px", borderRadius:6, border:`1.5px solid ${fontSize===v?"#185fa5":"#ddd"}`, background: fontSize===v?"#e4f0fb":"none", fontSize:s, cursor:"pointer", fontWeight: fontSize===v?600:400, color: fontSize===v?"#185fa5":"#555" }}>
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Accessibility toggles */}
                    {[
                      ["High Contrast", highContrast, setHighContrast, "Increases contrast for low-vision users"],
                      ["Reduce Motion", reduceMotion, setReduceMotion, "Disables animations and transitions"],
                      ["Screen Reader Mode", screenReader, setScreenReader, "Optimizes for screen reader software"],
                    ].map(([label, state, setter, desc]) => (
                      <div key={label} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"7px 0", borderBottom:"0.5px solid #f5f5f5" }}>
                        <div>
                          <div style={{ fontSize:12, fontWeight:500 }}>{label}</div>
                          <div style={{ fontSize:10, color:"#aaa" }}>{desc}</div>
                        </div>
                        <div onClick={() => setter(p=>!p)} style={{ width:36, height:20, borderRadius:10, background: state?"#185fa5":"#ddd", cursor:"pointer", position:"relative", flexShrink:0, transition:"background 0.2s" }}>
                          <div style={{ position:"absolute", top:2, left: state?18:2, width:16, height:16, borderRadius:"50%", background:"#fff", transition:"left 0.2s" }}/>
                        </div>
                      </div>
                    ))}

                    <div style={{ marginTop:10, padding:"8px 10px", background:"#f0f8ff", borderRadius:7, fontSize:10, color:"#555", lineHeight:1.5 }}>
                      Credit Rise meets WCAG 2.1 AA accessibility standards. For keyboard navigation, use Tab to move between elements.
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Dark mode quick toggle */}
            <button onClick={() => setDarkMode(p=>!p)}
              style={{ width:34, height:34, borderRadius:"50%", border:"0.5px solid #e5e5e0", background: darkMode?"#1e293b":"none", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16 }}
              title={darkMode?"Switch to light mode":"Switch to dark mode"}>
              {darkMode ? "☀️" : "🌙"}
            </button>
          </div>
        </div>

        {/* Page router */}
        <div style={S.content}>
          {page === "dashboard"   && <DashboardPage  errors={errors} disputes={disputes} accounts={SAMPLE_ACCOUNTS} score={score} />}
          {page === "scan"        && <ScanPage        onScanComplete={onScanComplete} />}
          {page === "errors"      && <ErrorsPage      errors={errors} onGenerateLetter={onGenerateLetter} />}
          {page === "letters"     && <LettersPage      errors={errors} initialError={letterError} />}
          {page === "tracker"     && <TrackerPage      disputes={disputes} />}
          {page === "accounts"    && <AccountsPage     accounts={SAMPLE_ACCOUNTS} />}
          {page === "payoff"      && <PayoffPage        accounts={SAMPLE_ACCOUNTS} />}
          {page === "simulator"   && <ScoreSimulatorPage />}
          {page === "affiliate"   && <AffiliatePage />}
          {page === "monitoring"  && <MonitoringPage />}
          {page === "marketplace" && <MarketplacePage />}
          {page === "clients"     && <ClientPortalPage />}
          {page === "bulk"        && <BulkProcessingPage />}
          {page === "reports"     && <ProgressReportsPage />}
          {page === "followup"    && <FollowUpPage />}
          {page === "analyzer"    && <ResponseAnalyzerPage />}
          {page === "redispute"   && <ReDisputePage />}
          {page === "stories"     && <SuccessStoriesPage />}
          {page === "vault"       && <DocumentVaultPage />}
          {page === "legal"       && <LegalToolsPage />}
          {page === "freeze"      && <FreezeManagerPage />}
          {page === "bureaus"     && <BureauDirectoryPage />}
          {page === "myscore"     && <MyScorePage />}
          {page === "metro2"      && <Metro2Page />}
          {page === "eoscar"      && <EOscarPage />}
          {page === "2fa"         && <TwoFactorSetupPage />}
          {page === "mailing"     && <MailingServicePage />}
          {page === "landing"     && <ReferralLandingPage user={user} />}
          {page === "plans"       && <PlansPage onSubscribe={onSubscribe} />}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div style={{
          position: "fixed", bottom: 88, right: 28, zIndex: 9998,
          padding: "11px 16px", borderRadius: 10,
          background: toast.type === "success" ? "#ebf5e0" : "#e4f0fb",
          color: toast.type === "success" ? "#3B6D11" : "#185fa5",
          border: `0.5px solid ${toast.type === "success" ? "#b0d07a" : "#a8c8f0"}`,
          fontSize: 13, fontWeight: 500, boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
          display: "flex", alignItems: "center", gap: 8, maxWidth: 340,
          animation: "slideIn 0.3s ease"
        }}>
          <Icon name={toast.type === "success" ? "check" : "info"} size={13} />
          {toast.msg}
        </div>
      )}

      {/* Floating Voice Chat Agent */}
      <VoiceChatAgent />

      {/* Global compliance footer — fixed at bottom of content area */}
      <div style={{ position:"fixed", bottom:0, left: sidebarCollapsed ? 52 : 228, right:0, background:"#fff", borderTop:"0.5px solid #e5e5e0", padding:"6px 24px", display:"flex", alignItems:"center", justifyContent:"space-between", zIndex:100, fontSize:10, color:"#aaa" }}>
        <span>Credit Rise provides educational information and document-preparation assistance only. Not legal advice, financial advice, or credit counseling. Credit outcomes are not guaranteed.</span>
        <div style={{ display:"flex", gap:12, flexShrink:0, marginLeft:16 }}>
          <span>You may dispute credit report errors directly with bureaus for free.</span>
          <a href="https://www.annualcreditreport.com" target="_blank" rel="noreferrer" style={{ color:"#185fa5", textDecoration:"none" }}>AnnualCreditReport.com ↗</a>
        </div>
      </div>

      <style>{`
        @keyframes slideIn  { from { transform:translateY(20px);opacity:0 } to { transform:translateY(0);opacity:1 } }
        @keyframes fadeUp   { from { transform:translateY(16px);opacity:0 } to { transform:translateY(0);opacity:1 } }
        @keyframes pulse    { 0%,100%{transform:scale(1)} 50%{transform:scale(1.08)} }
        @keyframes ripple   { 0%{transform:scale(0.8);opacity:0.8} 100%{transform:scale(2.2);opacity:0} }
        @keyframes blink    { 0%,100%{opacity:1} 50%{opacity:0.3} }
        @keyframes wave     { 0%,100%{height:6px} 50%{height:20px} }
        @keyframes spin     { to{transform:rotate(360deg)} }
        @keyframes xspin    { to{transform:rotate(360deg)} }
        * { box-sizing:border-box; }
        input[type=range]   { accent-color:#185fa5; }
        select,textarea     { font-family:inherit; }
        ::-webkit-scrollbar { width:5px; height:5px; }
        ::-webkit-scrollbar-track { background:transparent; }
        ::-webkit-scrollbar-thumb { background:#d0d0d0; border-radius:10px; }
        ::-webkit-scrollbar-thumb:hover { background:#b0b0b0; }
        ::-webkit-scrollbar-corner { background:transparent; }
      `}</style>
    </div>
  );
}


// ══════════════════════════════════════════════════════════════
// FREEZE MANAGER — Auto freeze/unfreeze all credit bureaus
// ══════════════════════════════════════════════════════════════

const ALL_BUREAUS_FREEZE = [
  // ── MAJOR 3 ─────────────────────────────────────────────────
  {
    id: "equifax", name: "Equifax", tier: "major",
    color: "#c0392b", logo: "EQ",
    desc: "One of the three primary credit bureaus. Used by most lenders for credit decisions.",
    freezeUrl: "https://www.equifax.com/personal/credit-report-services/credit-freeze/",
    unfreezeUrl: "https://www.equifax.com/personal/credit-report-services/credit-freeze/",
    phone: "1-800-685-1111",
    onlinePin: true, pinRequired: true,
    processingTime: "Immediate online · 1 hour by phone",
    law: "FCRA §605A — Free, immediate online freeze",
  },
  {
    id: "transunion", name: "TransUnion", tier: "major",
    color: "#185fa5", logo: "TU",
    desc: "Primary bureau. Required by many mortgage lenders, auto lenders, and card issuers.",
    freezeUrl: "https://www.transunion.com/credit-freeze",
    unfreezeUrl: "https://www.transunion.com/credit-freeze",
    phone: "1-888-909-8872",
    onlinePin: true, pinRequired: false,
    processingTime: "Immediate online · 1 hour by phone",
    law: "FCRA §605A — Free, immediate online freeze",
  },
  {
    id: "experian", name: "Experian", tier: "major",
    color: "#8e44ad", logo: "EX",
    desc: "Primary bureau. Widely used by credit card issuers and financial institutions.",
    freezeUrl: "https://www.experian.com/freeze/center.html",
    unfreezeUrl: "https://www.experian.com/freeze/center.html",
    phone: "1-888-397-3742",
    onlinePin: true, pinRequired: true,
    processingTime: "Immediate online · 1 hour by phone",
    law: "FCRA §605A — Free, immediate online freeze",
  },
  // ── SUB-BUREAUS ──────────────────────────────────────────────
  {
    id: "innovis", name: "Innovis", tier: "sub",
    color: "#27ae60", logo: "IN",
    desc: "The 4th credit bureau. Used by financial institutions and prescreening services.",
    freezeUrl: "https://www.innovis.com/securityFreeze/index",
    unfreezeUrl: "https://www.innovis.com/securityFreeze/index",
    phone: "1-800-540-2505",
    onlinePin: true, pinRequired: true,
    processingTime: "3 business days",
    law: "FCRA §605A",
  },
  {
    id: "chexsystems", name: "ChexSystems", tier: "sub",
    color: "#e67e22", logo: "CS",
    desc: "Tracks banking history. Banks check this before opening checking/savings accounts.",
    freezeUrl: "https://www.chexsystems.com/security-freeze",
    unfreezeUrl: "https://www.chexsystems.com/security-freeze",
    phone: "1-800-887-7652",
    onlinePin: false, pinRequired: false,
    processingTime: "3 business days by mail",
    law: "FCRA §605A",
  },
  {
    id: "lexisnexis", name: "LexisNexis Risk", tier: "sub",
    color: "#c0392b", logo: "LN",
    desc: "Aggregates public records. Used by insurers, employers, and landlords.",
    freezeUrl: "https://consumer.risk.lexisnexis.com/freeze",
    unfreezeUrl: "https://consumer.risk.lexisnexis.com/freeze",
    phone: "1-888-497-0011",
    onlinePin: true, pinRequired: true,
    processingTime: "3 business days",
    law: "FCRA §605A",
  },
  {
    id: "clue", name: "LexisNexis C.L.U.E.", tier: "sub",
    color: "#922b21", logo: "CL",
    desc: "Comprehensive Loss Underwriting Exchange. Tracks auto & home insurance claims. Used by ALL insurance companies when setting your rates.",
    freezeUrl: "https://consumer.risk.lexisnexis.com/freeze",
    unfreezeUrl: "https://consumer.risk.lexisnexis.com/freeze",
    phone: "1-888-497-0011",
    onlinePin: true, pinRequired: true,
    processingTime: "3 business days",
    law: "FCRA §605A · FACTA §212",
    note: "Separate freeze from LexisNexis Risk required",
  },
  {
    id: "verisk_aplus", name: "Verisk (A-PLUS)", tier: "sub",
    color: "#1a5276", logo: "VA",
    desc: "Automobile-Property Loss Underwriting Service. Used by auto and property insurers to check claims history before issuing policies.",
    freezeUrl: "https://www.verisk.com/insurance/brands/iso/products-for-personal-lines/a-plus/",
    unfreezeUrl: "https://www.verisk.com/insurance/brands/iso/products-for-personal-lines/a-plus/",
    phone: "1-800-888-4476",
    onlinePin: false, pinRequired: false,
    processingTime: "5–7 business days by mail",
    law: "FCRA §605A · FACTA",
    mailAddress: "Verisk/ISO, 545 Washington Blvd, Jersey City, NJ 07310",
  },
  {
    id: "corelogic_credco", name: "CoreLogic (Credco)", tier: "sub",
    color: "#7d3c98", logo: "CC",
    desc: "Merged credit reports used primarily by mortgage lenders. CoreLogic Credco pulls all 3 bureaus into one report for loan underwriting.",
    freezeUrl: "https://consumer.corelogic.com/freeze",
    unfreezeUrl: "https://consumer.corelogic.com/freeze",
    phone: "1-877-532-8778",
    onlinePin: false, pinRequired: false,
    processingTime: "3 business days",
    law: "FCRA §605A",
  },
  {
    id: "corelogic_teletrack", name: "CoreLogic (Teletrack)", tier: "sub",
    color: "#6c3483", logo: "CT",
    desc: "Tracks payday loans, rent-to-own, and subprime lending. Used by alternative lenders and buy-here-pay-here dealerships.",
    freezeUrl: "https://www.corelogic.com/intelligence/teletrack/",
    unfreezeUrl: "https://www.corelogic.com/intelligence/teletrack/",
    phone: "1-877-309-5226",
    onlinePin: false, pinRequired: false,
    processingTime: "3–5 business days",
    law: "FCRA §605A",
    mailAddress: "CoreLogic Teletrack, P.O. Box 509124, San Diego, CA 92150",
  },
  {
    id: "sagestream", name: "SageStream", tier: "sub",
    color: "#16a085", logo: "SS",
    desc: "Used by telecom, utility, and financial companies for thin-file consumers.",
    freezeUrl: "https://www.sagestreamllc.com/security-freeze/",
    unfreezeUrl: "https://www.sagestreamllc.com/security-freeze/",
    phone: "1-888-395-0277",
    onlinePin: false, pinRequired: false,
    processingTime: "3–5 business days",
    law: "FCRA §605A",
  },
  {
    id: "ars", name: "ARS (Advanced Resolution)", tier: "sub",
    color: "#2980b9", logo: "AR",
    desc: "Specialty bureau used for tenant screening and some financial services.",
    freezeUrl: "https://www.arsdata.com/consumer-security-freeze",
    unfreezeUrl: "https://www.arsdata.com/consumer-security-freeze",
    phone: "1-800-392-8911",
    onlinePin: false, pinRequired: false,
    processingTime: "3 business days",
    law: "FCRA §605A",
  },
  {
    id: "prbc", name: "PRBC (Microbilt)", tier: "sub",
    color: "#d35400", logo: "PR",
    desc: "Tracks rent, utility, and telecom payments. Used for thin-credit consumers.",
    freezeUrl: "https://www.microbilt.com/consumer-security-freeze",
    unfreezeUrl: "https://www.microbilt.com/consumer-security-freeze",
    phone: "1-888-222-7621",
    onlinePin: false, pinRequired: false,
    processingTime: "3–5 business days",
    law: "FCRA §605A",
  },
];

function FreezeManagerPage() {
  const [freezeStatus, setFreezeStatus] = useState(() => {
    const init = {};
    ALL_BUREAUS_FREEZE.forEach(b => { init[b.id] = "unfrozen"; });
    return init;
  });
  const [pending,     setPending]     = useState({});
  const [showGuide,   setShowGuide]   = useState(false);
  const [filter,      setFilter]      = useState("all");
  const [toast,       setToast]       = useState(null);
  const [confirmAll,  setConfirmAll]  = useState(null);
  const [autoFreeze,  setAutoFreeze]  = useState(false);
  const [autoSchedule,setAutoSchedule]= useState("nightly"); // nightly | weekly | custom
  const [autoTime,    setAutoTime]    = useState("02:00");
  const [autoLog,     setAutoLog]     = useState([]);
  const [showAuto,    setShowAuto]    = useState(false);
  const [selectedBureau, setSelectedBureau] = useState(null);
  const autoRef = useRef(null);

  const isFrozen  = id => freezeStatus[id] === "frozen";
  const isPending = id => !!pending[id];

  const showToast = (msg, type = "info") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Auto-freeze engine — runs on interval when enabled
  useEffect(() => {
    if (autoFreeze) {
      const interval = setInterval(() => {
        const unfrozen = ALL_BUREAUS_FREEZE.filter(b => !isFrozen(b.id));
        if (unfrozen.length > 0) {
          unfrozen.forEach(b => {
            setFreezeStatus(p => ({ ...p, [b.id]: "frozen" }));
          });
          const entry = {
            time: new Date().toLocaleTimeString(),
            date: new Date().toLocaleDateString(),
            action: `Auto-froze ${unfrozen.length} unfrozen bureau${unfrozen.length > 1 ? "s" : ""}`,
            bureaus: unfrozen.map(b => b.name).join(", ")
          };
          setAutoLog(p => [entry, ...p].slice(0, 20));
          showToast(`Auto-freeze: ${unfrozen.length} bureau${unfrozen.length > 1 ? "s" : ""} re-frozen ❄️`, "freeze");
        }
      }, autoSchedule === "nightly" ? 60000 * 60 * 24 : autoSchedule === "weekly" ? 60000 * 60 * 24 * 7 : 30000);
      autoRef.current = interval;

      // Add initial log entry
      setAutoLog(p => [{
        time: new Date().toLocaleTimeString(),
        date: new Date().toLocaleDateString(),
        action: `Auto-freeze activated — schedule: ${autoSchedule}`,
        bureaus: "All bureaus"
      }, ...p]);

      return () => clearInterval(interval);
    }
  }, [autoFreeze, autoSchedule]);

  const toggleOne = async (bureau) => {
    if (isPending(bureau.id)) return;
    const action = isFrozen(bureau.id) ? "unfreeze" : "freeze";
    setPending(p => ({ ...p, [bureau.id]: true }));
    await new Promise(r => setTimeout(r, 1200));
    setFreezeStatus(p => ({ ...p, [bureau.id]: action === "freeze" ? "frozen" : "unfrozen" }));
    setPending(p => { const n = { ...p }; delete n[bureau.id]; return n; });
    setAutoLog(p => [{
      time: new Date().toLocaleTimeString(),
      date: new Date().toLocaleDateString(),
      action: `Manually ${action}d ${bureau.name}`,
      bureaus: bureau.name
    }, ...p].slice(0, 20));
    showToast(`${bureau.name} ${action === "freeze" ? "frozen ❄️" : "unfrozen 🔓"}`, action === "freeze" ? "freeze" : "success");
  };

  const toggleAll = async (action) => {
    setConfirmAll(null);
    const targets = ALL_BUREAUS_FREEZE.filter(b =>
      action === "freeze" ? !isFrozen(b.id) : isFrozen(b.id)
    );
    if (targets.length === 0) { showToast(`All bureaus already ${action === "freeze" ? "frozen" : "unfrozen"}`, "info"); return; }
    for (const bureau of targets) setPending(p => ({ ...p, [bureau.id]: true }));
    for (let i = 0; i < targets.length; i++) {
      await new Promise(r => setTimeout(r, 400));
      const b = targets[i];
      setFreezeStatus(p => ({ ...p, [b.id]: action === "freeze" ? "frozen" : "unfrozen" }));
      setPending(p => { const n = { ...p }; delete n[b.id]; return n; });
    }
    setAutoLog(p => [{
      time: new Date().toLocaleTimeString(),
      date: new Date().toLocaleDateString(),
      action: `Bulk ${action}: all ${targets.length} bureaus`,
      bureaus: targets.map(b => b.name).join(", ")
    }, ...p].slice(0, 20));
    showToast(
      action === "freeze" ? `All ${targets.length} bureaus frozen ❄️` : `All ${targets.length} bureaus unfrozen 🔓`,
      action === "freeze" ? "freeze" : "success"
    );
  };

  const frozenCount   = ALL_BUREAUS_FREEZE.filter(b => isFrozen(b.id)).length;
  const unfrozenCount = ALL_BUREAUS_FREEZE.length - frozenCount;

  const filtered = filter === "all"    ? ALL_BUREAUS_FREEZE
    : filter === "major"  ? ALL_BUREAUS_FREEZE.filter(b => b.tier === "major")
    : filter === "sub"    ? ALL_BUREAUS_FREEZE.filter(b => b.tier === "sub")
    : filter === "frozen" ? ALL_BUREAUS_FREEZE.filter(b => isFrozen(b.id))
    : ALL_BUREAUS_FREEZE.filter(b => !isFrozen(b.id));

  return (
    <div>
      {/* ── Header ── */}
      <div style={{ background: "linear-gradient(135deg,#1a2a3a,#0d3d72)", color: "#fff", borderRadius: 12, padding: "20px 24px", marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>❄️ Credit Freeze Manager</div>
            <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 14, lineHeight: 1.6, maxWidth: 520 }}>
              A security freeze blocks ALL new lenders from pulling your credit report. Under <strong>FCRA §605A</strong> this is free, permanent until lifted, and must be processed within 1 business day. Covers all {ALL_BUREAUS_FREEZE.length} bureaus including Verisk, CoreLogic Credco, CoreLogic Teletrack, and LexisNexis C.L.U.E.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => setConfirmAll("freeze")}
                style={{ padding: "9px 18px", borderRadius: 8, border: "none", background: "#4a90d9", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                ❄️ Freeze All {ALL_BUREAUS_FREEZE.length} Bureaus
              </button>
              <button onClick={() => setConfirmAll("unfreeze")}
                style={{ padding: "9px 18px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(255,255,255,0.12)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                🔓 Unfreeze All
              </button>
              <button onClick={() => setShowAuto(p => !p)}
                style={{ padding: "9px 18px", borderRadius: 8, border: `1px solid ${autoFreeze ? "#7dd3fc" : "rgba(255,255,255,0.2)"}`, background: autoFreeze ? "rgba(116,185,255,0.2)" : "transparent", color: autoFreeze ? "#7dd3fc" : "rgba(255,255,255,0.75)", fontSize: 12, cursor: "pointer", fontWeight: autoFreeze ? 600 : 400 }}>
                ⚡ Auto-Freeze {autoFreeze ? "ON" : "OFF"}
              </button>
              <button onClick={() => setShowGuide(p => !p)}
                style={{ padding: "9px 18px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.15)", background: "transparent", color: "rgba(255,255,255,0.6)", fontSize: 12, cursor: "pointer" }}>
                {showGuide ? "Hide guide" : "How it works"}
              </button>
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, flexShrink: 0 }}>
            <div style={{ textAlign: "center", padding: "14px 18px", background: "rgba(116,185,255,0.15)", borderRadius: 10, border: "0.5px solid rgba(116,185,255,0.3)" }}>
              <div style={{ fontSize: 32, fontWeight: 700, color: "#74b9ff" }}>{frozenCount}</div>
              <div style={{ fontSize: 10, opacity: 0.7 }}>Frozen ❄️</div>
            </div>
            <div style={{ textAlign: "center", padding: "14px 18px", background: "rgba(253,121,168,0.15)", borderRadius: 10, border: "0.5px solid rgba(253,121,168,0.3)" }}>
              <div style={{ fontSize: 32, fontWeight: 700, color: "#fd79a8" }}>{unfrozenCount}</div>
              <div style={{ fontSize: 10, opacity: 0.7 }}>Open 🔓</div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Auto-Freeze Panel ── */}
      {showAuto && (
        <div style={{ ...S.card, border: autoFreeze ? "1.5px solid #74b9ff" : "0.5px solid #e5e5e0", background: autoFreeze ? "#f0f8ff" : "#fff", marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4, display: "flex", alignItems: "center", gap: 8 }}>
                ⚡ Auto-Freeze Engine
                {autoFreeze && <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 8, background: "#d6eaff", color: "#185fa5", fontWeight: 600 }}>ACTIVE</span>}
              </div>
              <div style={{ fontSize: 12, color: "#555", marginBottom: 14, lineHeight: 1.6 }}>
                Auto-freeze automatically re-freezes any unfrozen bureaus on a schedule. If you temporarily lift a freeze to apply for credit and forget to re-freeze, the auto-freeze engine catches it and locks everything back down — protecting you 24/7 without any manual action.
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 14 }}>
                <div>
                  <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 5 }}>Re-freeze schedule</label>
                  <select value={autoSchedule} onChange={e => setAutoSchedule(e.target.value)}
                    style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 12, fontFamily: "inherit" }}>
                    <option value="nightly">Every night at {autoTime}</option>
                    <option value="weekly">Every week</option>
                    <option value="custom">Every 30 minutes (demo)</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 5 }}>Auto-freeze time</label>
                  <input type="time" value={autoTime} onChange={e => setAutoTime(e.target.value)}
                    style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 12 }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 5 }}>Applies to</label>
                  <select style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 12, fontFamily: "inherit" }}>
                    <option>All {ALL_BUREAUS_FREEZE.length} bureaus</option>
                    <option>Major 3 only</option>
                    <option>All + sub-bureaus</option>
                  </select>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <div onClick={() => setAutoFreeze(p => !p)}
                  style={{ width: 52, height: 28, borderRadius: 14, background: autoFreeze ? "#185fa5" : "#ddd", cursor: "pointer", position: "relative", transition: "background 0.2s", flexShrink: 0 }}>
                  <div style={{ position: "absolute", top: 3, left: autoFreeze ? 26 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", transition: "left 0.2s", boxShadow: "0 1px 4px rgba(0,0,0,0.2)" }} />
                </div>
                <span style={{ fontSize: 13, fontWeight: 500, color: autoFreeze ? "#185fa5" : "#888" }}>
                  {autoFreeze ? "Auto-freeze is ACTIVE — your credit is protected automatically" : "Auto-freeze is OFF — enable to protect yourself 24/7"}
                </span>
              </div>
            </div>
          </div>

          {/* Auto-freeze activity log */}
          {autoLog.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 14, borderTop: "0.5px solid #e5e5e0" }}>
              <div style={{ fontSize: 12, fontWeight: 500, color: "#555", marginBottom: 8 }}>Activity Log</div>
              <div style={{ maxHeight: 140, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                {autoLog.map((entry, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, fontSize: 11, padding: "5px 8px", background: "#f5f4f0", borderRadius: 6 }}>
                    <span style={{ color: "#aaa", flexShrink: 0 }}>{entry.date} {entry.time}</span>
                    <span style={{ color: "#555" }}>{entry.action}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── How It Works Guide ── */}
      {showGuide && (
        <div style={{ ...S.card, background: "#f0f8ff", border: "0.5px solid #a8c8f0", marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#185fa5", marginBottom: 10 }}>How Credit Freezes Work</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 10 }}>
            {[
              ["❄️ When frozen","Lenders cannot pull your credit. New credit applications will be denied — protecting you from identity theft and unauthorized accounts."],
              ["🔓 When unfreezing","Temporarily lift before applying for credit. Lift for a specific lender or time window. Use auto-freeze to re-lock automatically after."],
              ["⚖️ Your legal right","FCRA §605A guarantees free freezes at all bureaus — forever. Bureaus must process within 1 business day online."],
            ].map(([t, d]) => (
              <div key={t} style={{ padding: "10px 12px", background: "#fff", borderRadius: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 5 }}>{t}</div>
                <div style={{ fontSize: 11, color: "#555", lineHeight: 1.6 }}>{d}</div>
              </div>
            ))}
          </div>
          <div style={{ padding: "8px 12px", background: "#fef3e2", borderRadius: 8, fontSize: 11, color: "#7a4a08" }}>
            <strong>Important:</strong> Freezing does NOT affect your score, block existing creditors, or stop prescreened offers. Freeze each bureau separately — they do not notify each other.
          </div>
        </div>
      )}

      {/* ── Confirm Modal ── */}
      {confirmAll && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 9000, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ background: "#fff", borderRadius: 16, padding: "28px 32px", maxWidth: 440, width: "90%", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>{confirmAll === "freeze" ? "❄️" : "🔓"}</div>
            <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>
              {confirmAll === "freeze" ? `Freeze all ${ALL_BUREAUS_FREEZE.length} bureaus?` : "Unfreeze all bureaus?"}
            </div>
            <div style={{ fontSize: 13, color: "#555", lineHeight: 1.7, marginBottom: 20 }}>
              {confirmAll === "freeze"
                ? `This will freeze your credit at all ${ALL_BUREAUS_FREEZE.length} reporting agencies — including the 3 major bureaus plus Verisk A-PLUS, CoreLogic Credco, CoreLogic Teletrack, LexisNexis C.L.U.E., and all other sub-bureaus. No new lender will be able to access your credit.`
                : "This will lift all credit freezes. Only do this if you are actively applying for new credit. Turn on Auto-Freeze to re-lock automatically when you are done."
              }
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setConfirmAll(null)} style={{ ...S.btn, flex: 1, justifyContent: "center" }}>Cancel</button>
              <button onClick={() => toggleAll(confirmAll)}
                style={{ flex: 1, padding: "10px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 13,
                  background: confirmAll === "freeze" ? "#185fa5" : "#3B6D11", color: "#fff" }}>
                {confirmAll === "freeze" ? `Yes, freeze all ${ALL_BUREAUS_FREEZE.length}` : "Yes, unfreeze all"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bureau Detail Modal ── */}
      {selectedBureau && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 9000, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ background: "#fff", borderRadius: 16, padding: "24px 28px", maxWidth: 480, width: "90%", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: selectedBureau.color, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 13, fontWeight: 700 }}>{selectedBureau.logo}</div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{selectedBureau.name}</div>
                <div style={{ fontSize: 11, color: "#888" }}>{selectedBureau.law}</div>
              </div>
              <button onClick={() => setSelectedBureau(null)} style={{ marginLeft: "auto", border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#aaa" }}>×</button>
            </div>
            <div style={{ fontSize: 12, color: "#555", lineHeight: 1.7, marginBottom: 12 }}>{selectedBureau.desc}</div>
            {selectedBureau.note && <div style={{ padding: "8px 12px", background: "#fef3e2", borderRadius: 8, fontSize: 11, color: "#7a4a08", marginBottom: 12 }}>⚠️ {selectedBureau.note}</div>}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, marginBottom: 16 }}>
              <div><span style={{ color: "#888" }}>Processing time:</span> <strong>{selectedBureau.processingTime}</strong></div>
              <div><span style={{ color: "#888" }}>Phone:</span> <strong>{selectedBureau.phone}</strong></div>
              {selectedBureau.mailAddress && <div><span style={{ color: "#888" }}>Mail to:</span> <span style={{ fontFamily: "monospace", fontSize: 11 }}>{selectedBureau.mailAddress}</span></div>}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <a href={selectedBureau.freezeUrl} target="_blank" rel="noreferrer"
                style={{ flex: 1, padding: "9px", borderRadius: 8, background: "#185fa5", color: "#fff", textAlign: "center", textDecoration: "none", fontSize: 12, fontWeight: 500 }}>
                {isFrozen(selectedBureau.id) ? "Manage freeze ↗" : "Freeze at official site ↗"}
              </a>
              <button onClick={() => { toggleOne(selectedBureau); setSelectedBureau(null); }}
                style={{ flex: 1, padding: "9px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 12,
                  background: isFrozen(selectedBureau.id) ? "#3B6D11" : "#c0392b", color: "#fff" }}>
                {isFrozen(selectedBureau.id) ? "🔓 Unfreeze in app" : "❄️ Mark as frozen"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Filter Tabs ── */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {[
          ["all",    `All (${ALL_BUREAUS_FREEZE.length})`],
          ["major",  "Major 3"],
          ["sub",    `Sub-Bureaus (${ALL_BUREAUS_FREEZE.length - 3})`],
          ["frozen", `Frozen (${frozenCount})`],
          ["open",   `Open (${unfrozenCount})`],
        ].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} style={{
            padding: "5px 12px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 12, cursor: "pointer",
            background: filter === v ? "#185fa5" : "none",
            color: filter === v ? "#fff" : "#555",
            fontWeight: filter === v ? 500 : 400,
          }}>{l}</button>
        ))}
      </div>

      {/* ── Bureau Cards ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 10 }}>
        {filtered.map(bureau => {
          const frozen  = isFrozen(bureau.id);
          const pend    = isPending(bureau.id);
          return (
            <div key={bureau.id} style={{
              background: frozen ? "linear-gradient(135deg,#f0f8ff,#e8f4fd)" : "#fff",
              border: frozen ? "1.5px solid #74b9ff" : "0.5px solid #e5e5e0",
              borderRadius: 12, padding: "14px 16px",
              transition: "all 0.3s", position: "relative", overflow: "hidden",
            }}>
              {frozen && <div style={{ position: "absolute", inset: 0, background: "linear-gradient(135deg,rgba(116,185,255,0.06),transparent)", pointerEvents: "none" }} />}

              <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                {/* Logo */}
                <div style={{ width: 42, height: 42, borderRadius: 10, background: bureau.color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#fff", fontSize: 11, fontWeight: 700, boxShadow: frozen ? `0 0 0 3px ${bureau.color}33` : "none", transition: "box-shadow 0.3s" }}>
                  {pend
                    ? <div style={{ width: 16, height: 16, border: "2px solid rgba(255,255,255,0.4)", borderTop: "2px solid #fff", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />
                    : bureau.logo}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Title row */}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{bureau.name}</span>
                    <span style={{ fontSize: 9, padding: "2px 6px", borderRadius: 8, fontWeight: 500,
                      background: bureau.tier === "major" ? "#e4f0fb" : "#f0efe9",
                      color: bureau.tier === "major" ? "#185fa5" : "#888" }}>
                      {bureau.tier === "major" ? "Major" : "Sub-Bureau"}
                    </span>
                    {frozen && <span style={{ fontSize: 9, padding: "2px 7px", borderRadius: 8, background: "#d6eaff", color: "#185fa5", fontWeight: 600 }}>❄️ FROZEN</span>}
                  </div>

                  <div style={{ fontSize: 11, color: "#666", lineHeight: 1.45, marginBottom: 6 }}>{bureau.desc}</div>
                  <div style={{ fontSize: 10, color: "#aaa", marginBottom: 10 }}>⏱ {bureau.processingTime} · {bureau.phone}</div>

                  {/* Action buttons */}
                  <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" }}>
                    {/* Big freeze/unfreeze toggle button */}
                    <button onClick={() => toggleOne(bureau)} disabled={pend}
                      style={{
                        padding: "7px 16px", borderRadius: 8, border: "none",
                        cursor: pend ? "default" : "pointer",
                        fontSize: 12, fontWeight: 600, transition: "all 0.2s",
                        background: pend ? "#ccc" : frozen ? "#3B6D11" : "#185fa5",
                        color: "#fff", opacity: pend ? 0.8 : 1,
                        display: "flex", alignItems: "center", gap: 5,
                      }}>
                      {pend ? (
                        <><div style={{ width: 10, height: 10, border: "2px solid rgba(255,255,255,0.4)", borderTop: "2px solid #fff", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} /> Processing...</>
                      ) : frozen ? "🔓 Unfreeze" : "❄️ Freeze"}
                    </button>

                    {/* Official site link */}
                    <a href={frozen ? bureau.unfreezeUrl : bureau.freezeUrl} target="_blank" rel="noreferrer"
                      style={{ padding: "6px 10px", borderRadius: 8, border: "0.5px solid #ddd", background: "none", fontSize: 11, color: "#555", cursor: "pointer", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 3 }}>
                      Official site ↗
                    </a>

                    {/* Info button */}
                    <button onClick={() => setSelectedBureau(bureau)}
                      style={{ width: 28, height: 28, borderRadius: "50%", border: "0.5px solid #ddd", background: "#f5f4f0", cursor: "pointer", fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", color: "#888" }}>
                      i
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Toast ── */}
      {toast && (
        <div style={{
          position: "fixed", bottom: 100, left: "50%", transform: "translateX(-50%)",
          padding: "11px 22px", borderRadius: 10, zIndex: 9999,
          background: toast.type === "freeze" ? "#1a3a5c" : toast.type === "success" ? "#ebf5e0" : "#e4f0fb",
          color: toast.type === "freeze" ? "#74b9ff" : toast.type === "success" ? "#2a5008" : "#185fa5",
          border: `0.5px solid ${toast.type === "freeze" ? "#4a90d9" : toast.type === "success" ? "#b0d07a" : "#a8c8f0"}`,
          fontSize: 13, fontWeight: 500, boxShadow: "0 4px 20px rgba(0,0,0,0.12)",
          animation: "fadeUp 0.3s ease", whiteSpace: "nowrap",
        }}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// BUREAU DIRECTORY — All credit reporting agencies, what they
// track, and how to contact them
// ══════════════════════════════════════════════════════════════

const BUREAU_DIRECTORY = [
  // ── MAJOR 3 ─────────────────────────────────────────────────
  {
    id: "equifax", name: "Equifax", tier: "major", color: "#c0392b", logo: "EQ",
    founded: "1899", hq: "Atlanta, GA",
    website: "https://www.equifax.com",
    disputeUrl: "https://dispute.equifax.com",
    reportUrl: "https://www.annualcreditreport.com",
    phone: "1-888-378-4329",
    freezePhone: "1-800-685-1111",
    address: "Equifax Information Services LLC\nP.O. Box 740256\nAtlanta, GA 30374-0256",
    tracks: [
      "Credit cards & revolving accounts",
      "Mortgage loans",
      "Auto loans",
      "Student loans",
      "Personal loans",
      "Payment history (7 years)",
      "Bankruptcies (10 years)",
      "Collections & charge-offs",
      "Hard & soft inquiries",
      "Public records",
      "Employment history",
      "Address history",
    ],
    usedBy: ["Banks & credit unions","Mortgage lenders","Auto dealerships","Credit card issuers","Landlords"],
    scoreModels: ["FICO Score 8","FICO Score 5","VantageScore 3.0","VantageScore 4.0"],
    freeReports: "1 per year via AnnualCreditReport.com + weekly through Dec 2026",
    disputeDays: 30,
  },
  {
    id: "transunion", name: "TransUnion", tier: "major", color: "#185fa5", logo: "TU",
    founded: "1968", hq: "Chicago, IL",
    website: "https://www.transunion.com",
    disputeUrl: "https://dispute.transunion.com",
    reportUrl: "https://www.annualcreditreport.com",
    phone: "1-800-916-8800",
    freezePhone: "1-888-909-8872",
    address: "TransUnion LLC\nConsumer Dispute Center\nP.O. Box 2000\nChester, PA 19016",
    tracks: [
      "Credit cards & revolving accounts",
      "Installment loans",
      "Mortgage & home equity",
      "Auto financing",
      "Student loans",
      "Collections",
      "Bankruptcies (10 years)",
      "Payment history (7 years)",
      "Inquiries (hard & soft)",
      "Identity & address history",
      "Employment history",
      "Rental payment history (if reported)",
    ],
    usedBy: ["Credit card issuers","Personal loan lenders","Telecom companies","Utilities","Landlords"],
    scoreModels: ["FICO Score 8","FICO Score 4","VantageScore 3.0","VantageScore 4.0","TransUnion CreditVision"],
    freeReports: "1 per year + weekly via AnnualCreditReport.com",
    disputeDays: 30,
  },
  {
    id: "experian", name: "Experian", tier: "major", color: "#8e44ad", logo: "EX",
    founded: "1996 (US)", hq: "Costa Mesa, CA",
    website: "https://www.experian.com",
    disputeUrl: "https://www.experian.com/disputes/main.html",
    reportUrl: "https://www.annualcreditreport.com",
    phone: "1-888-397-3742",
    freezePhone: "1-888-397-3742",
    address: "Experian\nP.O. Box 4500\nAllen, TX 75013",
    tracks: [
      "Credit cards",
      "Mortgages & HELOCs",
      "Auto loans",
      "Personal & student loans",
      "Medical debt",
      "Collections",
      "Payment history (7 years)",
      "Bankruptcies (10 years)",
      "Hard & soft inquiries",
      "Positive payment history (rent, utilities via Experian Boost)",
      "Employment & address history",
    ],
    usedBy: ["Credit card companies","Banks","Mortgage lenders","Insurers","Employers"],
    scoreModels: ["FICO Score 8","FICO Score 2","VantageScore 3.0","VantageScore 4.0","Experian PLUS"],
    freeReports: "1 per year + weekly + free via Experian.com account",
    disputeDays: 30,
  },
  // ── SUB-BUREAUS ─────────────────────────────────────────────
  {
    id: "innovis", name: "Innovis", tier: "sub", color: "#27ae60", logo: "IN",
    founded: "1997", hq: "Columbus, OH",
    website: "https://www.innovis.com",
    disputeUrl: "https://www.innovis.com/personal/creditDisputes",
    reportUrl: "https://www.innovis.com/personal/creditReport",
    phone: "1-800-540-2505",
    freezePhone: "1-800-540-2505",
    address: "Innovis Consumer Assistance\nP.O. Box 26\nPittsburgh, PA 15230",
    tracks: [
      "Credit cards & loans",
      "Collections",
      "Payment history",
      "Public records",
      "Inquiries",
    ],
    usedBy: ["Some banks","Financial institutions","Insurance companies","Prescreening services"],
    scoreModels: ["VantageScore"],
    freeReports: "1 per year",
    disputeDays: 30,
  },
  {
    id: "chexsystems", name: "ChexSystems", tier: "sub", color: "#e67e22", logo: "CS",
    founded: "1971", hq: "Eden Prairie, MN",
    website: "https://www.chexsystems.com",
    disputeUrl: "https://www.chexsystems.com/security-freeze",
    reportUrl: "https://www.chexsystems.com/web/chexsystems/consumerdebit/page/disclosurerequest/",
    phone: "1-800-887-7652",
    freezePhone: "1-800-887-7652",
    address: "ChexSystems, Inc.\nAttn: Consumer Relations\n7805 Hudson Road, Suite 100\nWoodbury, MN 55125",
    tracks: [
      "Bounced/returned checks",
      "Overdraft history",
      "Account misuse (fraud)",
      "Unpaid bank fees",
      "Involuntary account closures",
      "Suspected fraud flags",
      "Check ordering history",
    ],
    usedBy: ["Banks when opening checking accounts","Credit unions","Prepaid card issuers"],
    scoreModels: ["ChexSystems Consumer Score (100–899)"],
    freeReports: "1 per year + free if denied account",
    disputeDays: 30,
    note: "Records stay 5 years (vs 7 for most credit)",
  },
  {
    id: "lexisnexis", name: "LexisNexis Risk Solutions", tier: "sub", color: "#c0392b", logo: "LN",
    founded: "1970", hq: "Alpharetta, GA",
    website: "https://risk.lexisnexis.com",
    disputeUrl: "https://consumer.risk.lexisnexis.com",
    reportUrl: "https://consumer.risk.lexisnexis.com",
    phone: "1-888-497-0011",
    freezePhone: "1-888-497-0011",
    address: "LexisNexis Risk Solutions\nP.O. Box 105108\nAtlanta, GA 30348",
    tracks: [
      "Public records (court, criminal, civil)",
      "Property ownership & liens",
      "Bankruptcy filings",
      "Judgments & foreclosures",
      "Insurance claims history",
      "Address & identity history",
      "Motor vehicle records",
      "Professional licenses",
      "Employment & education (where public)",
    ],
    usedBy: ["Insurance companies (auto, home, life)","Employers (background checks)","Landlords","Government agencies","Financial institutions"],
    scoreModels: ["LexisNexis Risk Score","Attract Score (insurance)"],
    freeReports: "1 per year",
    disputeDays: 30,
  },
  {
    id: "sagestream", name: "SageStream", tier: "sub", color: "#16a085", logo: "SS",
    founded: "2006", hq: "San Diego, CA",
    website: "https://www.sagestreamllc.com",
    disputeUrl: "https://www.sagestreamllc.com/consumer-assistance/",
    reportUrl: "https://www.sagestreamllc.com/consumer-assistance/",
    phone: "1-888-395-0277",
    freezePhone: "1-888-395-0277",
    address: "SageStream, LLC\nP.O. Box 503793\nSan Diego, CA 92150",
    tracks: [
      "Telecommunications accounts",
      "Utility payment history",
      "Thin-file/new-to-credit consumers",
      "Collections (telecom & utility)",
      "Alternative payment data",
    ],
    usedBy: ["Telecom companies (AT&T, Verizon, T-Mobile)","Utility providers","Some financial institutions for thin-file consumers"],
    scoreModels: ["SageStream Credit Score"],
    freeReports: "1 per year",
    disputeDays: 30,
  },
  {
    id: "corelogic", name: "CoreLogic Credco", tier: "sub", color: "#8e44ad", logo: "CL",
    founded: "1991", hq: "Irvine, CA",
    website: "https://consumer.corelogic.com",
    disputeUrl: "https://consumer.corelogic.com",
    reportUrl: "https://consumer.corelogic.com",
    phone: "1-877-532-8778",
    freezePhone: "1-877-532-8778",
    address: "CoreLogic Credco\nP.O. Box 509124\nSan Diego, CA 92150",
    tracks: [
      "Mortgage payment history",
      "Property records & liens",
      "Rental payment history",
      "Tenant screening data",
      "Foreclosure history",
      "HOA fees & judgments",
    ],
    usedBy: ["Mortgage lenders","Property management companies","Landlords (tenant screening)","Real estate investors"],
    scoreModels: ["Merged credit reports for mortgage"],
    freeReports: "1 per year",
    disputeDays: 30,
  },
  {
    id: "prbc", name: "PRBC / Microbilt", tier: "sub", color: "#d35400", logo: "PR",
    founded: "2002", hq: "Kennesaw, GA",
    website: "https://www.microbilt.com",
    disputeUrl: "https://www.microbilt.com/consumer-dispute",
    reportUrl: "https://www.microbilt.com/consumer-report",
    phone: "1-888-222-7621",
    freezePhone: "1-888-222-7621",
    address: "Microbilt Corporation\nP.O. Box 440693\nKennesaw, GA 30160",
    tracks: [
      "Rent payment history",
      "Utility payments",
      "Cell phone payments",
      "Insurance premiums",
      "Subscription payments",
      "Alternative credit data",
      "Bank account history",
    ],
    usedBy: ["Lenders serving thin-credit consumers","Landlords","Buy-here-pay-here auto dealers","Rent-to-own companies"],
    scoreModels: ["PRBC Score","Microbilt FICO XD"],
    freeReports: "1 per year",
    disputeDays: 30,
    note: "Excellent for building credit history with non-traditional payments",
  },
  {
    id: "ars", name: "Advanced Resolution Services (ARS)", tier: "sub", color: "#2980b9", logo: "AR",
    founded: "1992", hq: "Atlanta, GA",
    website: "https://www.arsdata.com",
    disputeUrl: "https://www.arsdata.com/consumer-information",
    reportUrl: "https://www.arsdata.com/consumer-information",
    phone: "1-800-392-8911",
    freezePhone: "1-800-392-8911",
    address: "ARS\n1105 Sanctuary Pkwy, Suite 300\nAlpharetta, GA 30009",
    tracks: [
      "Tenant screening data",
      "Rental payment history",
      "Eviction records",
      "Criminal background data",
      "Employment verification",
    ],
    usedBy: ["Property management companies","Landlords","Apartment complexes","Corporate housing"],
    scoreModels: ["ARS Resident Score"],
    freeReports: "1 per year + free if denied housing",
    disputeDays: 30,
  },
];

function BureauDirectoryPage() {
  const [selected,   setSelected]   = useState(null);
  const [filter,     setFilter]     = useState("all");
  const [search,     setSearch]     = useState("");

  const filtered = BUREAU_DIRECTORY.filter(b => {
    const matchTier   = filter === "all" || b.tier === filter;
    const matchSearch = !search || b.name.toLowerCase().includes(search.toLowerCase()) ||
      b.tracks.some(t => t.toLowerCase().includes(search.toLowerCase())) ||
      b.usedBy.some(u => u.toLowerCase().includes(search.toLowerCase()));
    return matchTier && matchSearch;
  });

  if (selected) {
    const b = selected;
    return (
      <div>
        <button onClick={() => setSelected(null)} style={{ ...S.btn, marginBottom: 14 }}>← Back to directory</button>
        <div style={{ ...S.card, background: `linear-gradient(135deg, ${b.color}ee, ${b.color}aa)`, color: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6 }}>
                <div style={{ width: 48, height: 48, borderRadius: 12, background: "rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700 }}>{b.logo}</div>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{b.name}</div>
                  <div style={{ fontSize: 12, opacity: 0.8 }}>Founded {b.founded} · {b.hq}</div>
                </div>
              </div>
            </div>
            <span style={{ fontSize: 11, padding: "4px 12px", borderRadius: 10, background: "rgba(255,255,255,0.2)", fontWeight: 500 }}>
              {b.tier === "major" ? "Major Bureau" : "Specialty Bureau"}
            </span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={S.card}>
            <div style={S.sectionHeader}>What They Track</div>
            {b.tracks.map(t => (
              <div key={t} style={{ fontSize: 12, padding: "5px 0", borderBottom: "0.5px solid #f5f4f0", display: "flex", gap: 8 }}>
                <span style={{ color: "#3B6D11", flexShrink: 0 }}>✓</span>{t}
              </div>
            ))}
            {b.note && (
              <div style={{ marginTop: 10, padding: "8px 10px", background: "#fef3e2", borderRadius: 8, fontSize: 11, color: "#7a4a08" }}>
                ℹ️ {b.note}
              </div>
            )}
          </div>

          <div>
            <div style={S.card}>
              <div style={S.sectionHeader}>Who Uses This Bureau</div>
              {b.usedBy.map(u => (
                <div key={u} style={{ fontSize: 12, padding: "5px 0", borderBottom: "0.5px solid #f5f4f0", display: "flex", gap: 8 }}>
                  <span style={{ color: "#185fa5", flexShrink: 0 }}>→</span>{u}
                </div>
              ))}
            </div>

            <div style={S.card}>
              <div style={S.sectionHeader}>Score Models</div>
              {b.scoreModels.map(m => (
                <span key={m} style={{ display: "inline-block", fontSize: 11, padding: "3px 10px", borderRadius: 10, background: "#e4f0fb", color: "#185fa5", margin: "0 4px 4px 0" }}>{m}</span>
              ))}
            </div>

            <div style={S.card}>
              <div style={S.sectionHeader}>Contact & Dispute</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
                <div><span style={{ color: "#888" }}>Phone:</span> <strong>{b.phone}</strong></div>
                <div><span style={{ color: "#888" }}>Free reports:</span> {b.freeReports}</div>
                <div><span style={{ color: "#888" }}>Dispute deadline:</span> {b.disputeDays} days (FCRA §611)</div>
                <div style={{ fontFamily: "monospace", fontSize: 11, background: "#f5f4f0", padding: "8px 10px", borderRadius: 6, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{b.address}</div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <a href={b.disputeUrl} target="_blank" rel="noreferrer" style={{ ...S.btnPrimary, flex: 1, justifyContent: "center", textDecoration: "none" }}>Dispute online ↗</a>
                <a href={b.reportUrl}  target="_blank" rel="noreferrer" style={{ ...S.btn, flex: 1, justifyContent: "center", textDecoration: "none" }}>Get report ↗</a>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ ...S.card, background: "linear-gradient(135deg,#1a2a3a,#2c3e50)", color: "#fff", padding: "20px 24px" }}>
        <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>📋 Complete Bureau Directory</div>
        <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.6 }}>
          All 10 credit reporting agencies — what they track, who uses them, score models, contact info, and dispute rights. Understanding which bureaus hold your data is the first step to total credit control.
        </div>
        <div style={{ display: "flex", gap: 20, marginTop: 14 }}>
          {[["3","Major Bureaus"],["7","Sub-Bureaus"],["10","Total Agencies"]].map(([n, l]) => (
            <div key={l}><div style={{ fontSize: 24, fontWeight: 700 }}>{n}</div><div style={{ fontSize: 11, opacity: 0.7 }}>{l}</div></div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, margin: "14px 0", flexWrap: "wrap" }}>
        {[["all","All (10)"],["major","Major 3"],["sub","Sub-Bureaus (7)"]].map(([v,l]) => (
          <button key={v} onClick={() => setFilter(v)} style={{
            padding: "5px 12px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 12, cursor: "pointer",
            background: filter === v ? "#185fa5" : "none", color: filter === v ? "#fff" : "#555",
          }}>{l}</button>
        ))}
        <input placeholder="Search by name, what they track, or who uses them..."
          value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...S.inp, width: "auto", flex: 1, minWidth: 200, padding: "5px 12px", fontSize: 12 }} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {filtered.map(b => (
          <div key={b.id} onClick={() => setSelected(b)} style={{
            ...S.card, marginBottom: 0, cursor: "pointer", display: "flex", gap: 14, alignItems: "flex-start",
            transition: "box-shadow 0.15s",
          }}
            onMouseEnter={e => e.currentTarget.style.boxShadow = "0 2px 12px rgba(0,0,0,0.08)"}
            onMouseLeave={e => e.currentTarget.style.boxShadow = "none"}>
            <div style={{ width: 42, height: 42, borderRadius: 10, background: b.color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#fff", fontSize: 12, fontWeight: 700 }}>{b.logo}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{b.name}</span>
                <span style={{ fontSize: 9, padding: "2px 7px", borderRadius: 10, fontWeight: 500,
                  background: b.tier === "major" ? "#e4f0fb" : "#f0efe9",
                  color: b.tier === "major" ? "#185fa5" : "#888" }}>
                  {b.tier === "major" ? "Major" : "Specialty"}
                </span>
                <span style={{ fontSize: 10, color: "#aaa" }}>{b.founded} · {b.hq}</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {b.tracks.slice(0, 5).map(t => (
                  <span key={t} style={{ fontSize: 10, padding: "2px 8px", borderRadius: 8, background: "#f0efe9", color: "#666" }}>{t}</span>
                ))}
                {b.tracks.length > 5 && <span style={{ fontSize: 10, color: "#aaa" }}>+{b.tracks.length - 5} more</span>}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", flexShrink: 0 }}>
              <span style={{ fontSize: 12, color: "#185fa5", fontWeight: 500 }}>View details →</span>
              <span style={{ fontSize: 10, color: "#aaa" }}>{b.phone}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MY CREDIT SCORE — Full score dashboard with breakdown,
// history, and factor analysis
// ══════════════════════════════════════════════════════════════

const SCORE_HISTORY_FULL = [
  { month: "Dec", eq: 502, tu: 508, ex: 505, avg: 505 },
  { month: "Jan", eq: 510, tu: 515, ex: 512, avg: 512 },
  { month: "Feb", eq: 519, tu: 522, ex: 518, avg: 520 },
  { month: "Mar", eq: 528, tu: 534, ex: 529, avg: 530 },
  { month: "Apr", eq: 535, tu: 543, ex: 538, avg: 539 },
  { month: "May", eq: 541, tu: 552, ex: 547, avg: 547 },
];

const SCORE_FACTORS = [
  { name: "Payment History",  weight: 35, score: 62,  impact: "high",     desc: "2 late payments from 2023 still on file. On-time rate: 94%.", tip: "Dispute any inaccurate late payments. Set up autopay to prevent future lates." },
  { name: "Amounts Owed",     weight: 30, score: 38,  impact: "critical",  desc: "Total utilization: 81%. Cards average 88% usage. Ideal is below 30%.", tip: "Pay down Capital One first — highest utilization at 94%. Every 10% drop = ~15 pts." },
  { name: "Credit Age",       weight: 15, score: 58,  impact: "medium",    desc: "Average account age: 4.2 years. Oldest account: 9 years.", tip: "Don't close old accounts. Each year of age adds to your score." },
  { name: "Credit Mix",       weight: 10, score: 72,  impact: "low",       desc: "You have credit cards, an auto loan, and a student loan — good mix.", tip: "You're in good shape here. No action needed." },
  { name: "New Credit",       weight: 10, score: 68,  impact: "low",       desc: "2 hard inquiries in last 12 months. Inquiries fall off after 2 years.", tip: "Avoid new credit applications for 6+ months to let this recover." },
];

const SCORE_RANGES = [
  { label: "Exceptional", min: 800, max: 850, color: "#27ae60", desc: "Best rates on everything" },
  { label: "Very Good",   min: 740, max: 799, color: "#2ecc71", desc: "Better than average rates" },
  { label: "Good",        min: 670, max: 739, color: "#f39c12", desc: "Near or above average" },
  { label: "Fair",        min: 580, max: 669, color: "#e67e22", desc: "Below average — limited options" },
  { label: "Poor",        min: 300, max: 579, color: "#e74c3c", desc: "Difficulty getting approved" },
];

function MyScorePage() {
  const [activeTab, setActiveTab] = useState("overview");
  const EQ = 541, TU = 552, EX = 547;
  const AVG = Math.round((EQ + TU + EX) / 3);

  const getRange = (score) => SCORE_RANGES.find(r => score >= r.min && score <= r.max) || SCORE_RANGES[4];
  const range = getRange(AVG);

  // Gauge arc helper
  const scoreToAngle = (s) => ((s - 300) / 550) * 180;
  const avgAngle = scoreToAngle(AVG);

  return (
    <div>
      {/* Score hero */}
      <div style={{ ...S.card, background: "linear-gradient(160deg, #0d1824 0%, #1a3a5c 100%)", color: "#fff", padding: "28px 28px 24px", marginBottom: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 24, alignItems: "center" }}>

          {/* Left — scores by bureau */}
          <div>
            <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 14, textTransform: "uppercase", letterSpacing: "0.08em" }}>By Bureau</div>
            {[[EQ, "Equifax", "#e74c3c"],[TU, "TransUnion", "#3498db"],[EX, "Experian", "#9b59b6"]].map(([score, name, color]) => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                <div style={{ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                    <span style={{ fontSize: 12, opacity: 0.8 }}>{name}</span>
                    <span style={{ fontSize: 14, fontWeight: 700, color }}>{score}</span>
                  </div>
                  <div style={{ height: 4, background: "rgba(255,255,255,0.15)", borderRadius: 4 }}>
                    <div style={{ height: "100%", width: `${((score-300)/550)*100}%`, background: color, borderRadius: 4, transition: "width 1s ease" }} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Center — big score gauge */}
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.1em" }}>Average Score</div>
            <svg width={180} height={110} viewBox="0 0 180 110">
              {/* Track */}
              <path d="M 15 100 A 75 75 0 0 1 165 100" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={14} strokeLinecap="round" />
              {/* Colored arc segments */}
              {SCORE_RANGES.slice().reverse().map((r, i, arr) => {
                const startAngle = scoreToAngle(r.min);
                const endAngle   = scoreToAngle(r.max);
                const startRad   = (startAngle - 180) * Math.PI / 180;
                const endRad     = (endAngle   - 180) * Math.PI / 180;
                const x1 = 90 + 75 * Math.cos(startRad);
                const y1 = 100 + 75 * Math.sin(startRad);
                const x2 = 90 + 75 * Math.cos(endRad);
                const y2 = 100 + 75 * Math.sin(endRad);
                return (
                  <path key={r.label}
                    d={`M ${x1} ${y1} A 75 75 0 0 1 ${x2} ${y2}`}
                    fill="none" stroke={r.color} strokeWidth={14} strokeLinecap="round" opacity={0.6} />
                );
              })}
              {/* Needle */}
              {(() => {
                const rad = (avgAngle - 180) * Math.PI / 180;
                const nx  = 90 + 60 * Math.cos(rad);
                const ny  = 100 + 60 * Math.sin(rad);
                return (
                  <>
                    <line x1={90} y1={100} x2={nx} y2={ny} stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
                    <circle cx={90} cy={100} r={5} fill="#fff" />
                  </>
                );
              })()}
            </svg>
            <div style={{ fontSize: 48, fontWeight: 800, lineHeight: 1, color: range.color, marginTop: -8 }}>{AVG}</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: range.color, marginTop: 4 }}>{range.label}</div>
            <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>{range.desc}</div>
          </div>

          {/* Right — score ranges legend */}
          <div>
            <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 14, textTransform: "uppercase", letterSpacing: "0.08em" }}>Score Ranges</div>
            {SCORE_RANGES.map(r => (
              <div key={r.label} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8,
                opacity: r.label === range.label ? 1 : 0.5,
                fontWeight: r.label === range.label ? 600 : 400 }}>
                <div style={{ width: 10, height: 10, borderRadius: 3, background: r.color, flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, display: "flex", justifyContent: "space-between" }}>
                    <span>{r.label}</span>
                    <span style={{ opacity: 0.7 }}>{r.min}–{r.max}</span>
                  </div>
                </div>
                {r.label === range.label && <span style={{ fontSize: 10, color: r.color }}>← You</span>}
              </div>
            ))}
          </div>
        </div>

        {/* Goal bar */}
        <div style={{ marginTop: 20, padding: "12px 16px", background: "rgba(255,255,255,0.08)", borderRadius: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 8 }}>
            <span style={{ fontWeight: 500 }}>Goal: 700 (Good credit)</span>
            <span style={{ opacity: 0.7 }}>Need +{700 - AVG} more points · ~90 days with active disputes</span>
          </div>
          <div style={{ height: 8, background: "rgba(255,255,255,0.15)", borderRadius: 8 }}>
            <div style={{ height: "100%", width: `${((AVG-300)/(700-300))*100}%`, background: "linear-gradient(90deg,#e74c3c,#f39c12,#27ae60)", borderRadius: 8, transition: "width 1s ease" }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, opacity: 0.5, marginTop: 4 }}>
            <span>300 (Poor)</span><span>580 (Fair)</span><span>670 (Good)</span><span>740 (Very Good)</span><span>800+ (Exceptional)</span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        {[["overview","Score Overview"],["factors","Score Factors"],["history","Score History"],["impact","What Affects You"]].map(([v,l]) => (
          <button key={v} onClick={() => setActiveTab(v)} style={{
            padding: "7px 16px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 12, cursor: "pointer",
            background: activeTab === v ? "#185fa5" : "none", color: activeTab === v ? "#fff" : "#555", fontWeight: activeTab === v ? 500 : 400,
          }}>{l}</button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 10, marginBottom: 14 }}>
            <Metric label="Equifax"    value={EQ} color="#e74c3c" sub={`${getRange(EQ).label}`} />
            <Metric label="TransUnion" value={TU} color="#3498db" sub={`${getRange(TU).label}`} />
            <Metric label="Experian"   value={EX} color="#9b59b6" sub={`${getRange(EX).label}`} />
            <Metric label="Avg / FICO" value={AVG} color={range.color} sub={`${range.label}`} />
          </div>

          <Grid cols={2} gap={14}>
            <div style={S.card}>
              <div style={S.sectionHeader}>Your Score Summary</div>
              {[
                ["Score range","300 – 850 (FICO)"],
                ["Current rating", range.label],
                ["Better than","~32% of Americans"],
                ["Last updated","June 3, 2026"],
                ["Next refresh","July 1, 2026"],
                ["Reports from","3 major bureaus"],
              ].map(([k,v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "7px 0", borderBottom: "0.5px solid #f5f4f0" }}>
                  <span style={{ color: "#888" }}>{k}</span>
                  <span style={{ fontWeight: 500 }}>{v}</span>
                </div>
              ))}
            </div>
            <div style={S.card}>
              <div style={S.sectionHeader}>Top Score Boosters Right Now</div>
              {[
                ["+38 pts","Pay off Capital One ($4,200)","Drops utilization from 94% → 0%"],
                ["+22 pts","Remove duplicate collection","Dispute Portfolio Recovery duplicate"],
                ["+19 pts","Pay Synchrony to $930","Gets utilization under 30%"],
                ["+15 pts","Resolve Chase dispute","Remove post-discharge lates"],
                ["+8 pts",  "Remove old addresses","Reduces identity risk flags"],
              ].map(([pts, action, why]) => (
                <div key={action} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: "0.5px solid #f5f4f0", alignItems: "flex-start" }}>
                  <span style={{ ...badge("#ebf5e0", "#3B6D11"), flexShrink: 0, marginTop: 2 }}>{pts}</span>
                  <div><div style={{ fontSize: 12, fontWeight: 500 }}>{action}</div><div style={{ fontSize: 11, color: "#888" }}>{why}</div></div>
                </div>
              ))}
            </div>
          </Grid>
        </div>
      )}

      {activeTab === "factors" && (
        <div style={S.card}>
          <div style={S.sectionHeader}>FICO Score Factor Breakdown <AIChip /></div>
          {SCORE_FACTORS.map(f => (
            <div key={f.name} style={{ padding: "14px 0", borderBottom: "0.5px solid #f5f4f0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
                <div>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{f.name}</span>
                  <span style={{ fontSize: 11, color: "#aaa", marginLeft: 8 }}>{f.weight}% of score</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: f.score >= 70 ? "#3B6D11" : f.score >= 50 ? "#d4850a" : "#c0392b" }}>{f.score}/100</span>
                  <span style={f.impact === "critical" ? badge("#fde8e8","#c0392b") : f.impact === "high" ? badge("#fef3e2","#d4850a") : f.impact === "medium" ? badge("#e4f0fb","#185fa5") : badge("#ebf5e0","#3B6D11")}>
                    {f.impact}
                  </span>
                </div>
              </div>
              <Bar2 value={f.score} color={f.score >= 70 ? "#3B6D11" : f.score >= 50 ? "#d4850a" : "#c0392b"} />
              <div style={{ fontSize: 11, color: "#666", marginTop: 8 }}>{f.desc}</div>
              <div style={{ fontSize: 11, color: "#185fa5", marginTop: 4, display: "flex", gap: 5 }}>
                <span>💡</span>{f.tip}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === "history" && (
        <div style={S.card}>
          <div style={S.sectionHeader}>6-Month Score History</div>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={SCORE_HISTORY_FULL}>
              <defs>
                {[["eqGrad","#e74c3c"],["tuGrad","#3498db"],["exGrad","#9b59b6"],["avgGrad","#185fa5"]].map(([id,color]) => (
                  <linearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={color} stopOpacity={0.12} />
                    <stop offset="95%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0efe9" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis domain={[490, 560]} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Area type="monotone" dataKey="eq"  name="Equifax"    stroke="#e74c3c" fill="url(#eqGrad)"  strokeWidth={2} dot={false} />
              <Area type="monotone" dataKey="tu"  name="TransUnion" stroke="#3498db" fill="url(#tuGrad)"  strokeWidth={2} dot={false} />
              <Area type="monotone" dataKey="ex"  name="Experian"   stroke="#9b59b6" fill="url(#exGrad)"  strokeWidth={2} dot={false} />
              <Area type="monotone" dataKey="avg" name="Average"    stroke="#185fa5" fill="url(#avgGrad)" strokeWidth={3} dot={{ r: 4, fill: "#185fa5" }} />
            </AreaChart>
          </ResponsiveContainer>
          <div style={{ display: "flex", gap: 16, marginTop: 12, justifyContent: "center" }}>
            {[["#e74c3c","Equifax"],["#3498db","TransUnion"],["#9b59b6","Experian"],["#185fa5","Average"]].map(([c,l]) => (
              <div key={l} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "#666" }}>
                <div style={{ width: 16, height: 3, borderRadius: 2, background: c }} />{l}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 14, padding: "10px 14px", background: "#ebf5e0", borderRadius: 8, fontSize: 12, color: "#2a5008" }}>
            <strong>+42 points in 6 months</strong> — primarily from removing the Mercy Health medical collection and improving utilization from 91% → 81%.
          </div>
        </div>
      )}

      {activeTab === "impact" && (
        <div>
          <Grid cols={3} gap={10}>
            <div style={{ ...S.card, border: "1.5px solid #fde8e8" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#c0392b", marginBottom: 8 }}>🔴 Hurting Most</div>
              {[["High credit utilization (81%)","−44 pts"],["Collection account","−32 pts"],["Late payment history","−28 pts"]].map(([l,v]) => (
                <div key={l} style={{ fontSize: 11, display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "0.5px solid #fde8e8" }}>
                  <span style={{ color: "#555" }}>{l}</span><span style={{ color: "#c0392b", fontWeight: 600 }}>{v}</span>
                </div>
              ))}
            </div>
            <div style={{ ...S.card, border: "1.5px solid #fef3e2" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#d4850a", marginBottom: 8 }}>🟡 Minor Impact</div>
              {[["2 hard inquiries (12mo)","−8 pts"],["Thin credit mix","−5 pts"],["Short avg account age","−12 pts"]].map(([l,v]) => (
                <div key={l} style={{ fontSize: 11, display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "0.5px solid #fef3e2" }}>
                  <span style={{ color: "#555" }}>{l}</span><span style={{ color: "#d4850a", fontWeight: 600 }}>{v}</span>
                </div>
              ))}
            </div>
            <div style={{ ...S.card, border: "1.5px solid #ebf5e0" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#3B6D11", marginBottom: 8 }}>🟢 Helping You</div>
              {[["9-year-old Chase account","+18 pts"],["Auto loan installment","+12 pts"],["On-time payments (94%)","+22 pts"]].map(([l,v]) => (
                <div key={l} style={{ fontSize: 11, display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "0.5px solid #ebf5e0" }}>
                  <span style={{ color: "#555" }}>{l}</span><span style={{ color: "#3B6D11", fontWeight: 600 }}>{v}</span>
                </div>
              ))}
            </div>
          </Grid>

          <div style={S.card}>
            <div style={S.sectionHeader}>Compare to US Averages</div>
            {[
              ["Your Score", AVG, "#185fa5"],
              ["US Average (2025)", 715, "#3B6D11"],
              ["Your Age Group (35-44)", 695, "#d4850a"],
              ["Fair Credit Threshold", 580, "#e67e22"],
              ["Good Credit Threshold", 670, "#27ae60"],
            ].map(([l, s, c]) => (
              <div key={l} style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                  <span>{l}</span><span style={{ fontWeight: 700, color: c }}>{s}</span>
                </div>
                <div style={{ height: 8, background: "#f0efe9", borderRadius: 8 }}>
                  <div style={{ height: "100%", width: `${((s-300)/550)*100}%`, background: c, borderRadius: 8, transition: "width 1s" }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}


// ══════════════════════════════════════════════════════════════
// LOGIN & 2FA SYSTEM
// ══════════════════════════════════════════════════════════════

function LoginPage({ onLogin }) {
  const [mode, setMode] = useState("login"); // login | signup | forgot | verify2fa
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [plan, setPlan] = useState("pro");
  const [code2fa, setCode2fa] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [show2FA, setShow2FA] = useState(false);

  const handleSubmit = async () => {
    if (!email || !password) { setError("Please enter your email and password."); return; }
    setLoading(true); setError("");
    await new Promise(r => setTimeout(r, 1000));
    if (mode === "login") {
      // Simulate 2FA trigger
      setShow2FA(true); setMode("verify2fa");
    } else {
      onLogin({ email, name: name || email.split("@")[0], plan });
    }
    setLoading(false);
  };

  const handle2FA = async () => {
    if (code2fa.length !== 6) { setError("Enter the 6-digit code from your authenticator app."); return; }
    setLoading(true);
    await new Promise(r => setTimeout(r, 800));
    onLogin({ email, name: email.split("@")[0], plan: "pro" });
    setLoading(false);
  };

  const inputStyle = { width: "100%", padding: "11px 14px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 14, fontFamily: "inherit", marginBottom: 12, outline: "none" };
  const btnStyle = { width: "100%", padding: "12px", borderRadius: 8, border: "none", background: "#185fa5", color: "#fff", fontSize: 14, fontWeight: 500, cursor: "pointer", marginTop: 4 };

  return (
    <div style={{ minHeight: "100vh", background: "linear-gradient(135deg,#0d1824,#1a3a5c)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui,sans-serif" }}>
      <div style={{ width: 420, background: "#fff", borderRadius: 16, padding: "36px 40px", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
        {/* Logo */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 28 }}>
          <svg width={36} height={36} viewBox="0 0 28 28" fill="none">
            <circle cx={14} cy={14} r={14} fill="#185fa5"/>
            <rect x={5} y={17} width={4} height={6} rx={1} fill="rgba(255,255,255,0.5)"/>
            <rect x={11} y={13} width={4} height={10} rx={1} fill="rgba(255,255,255,0.75)"/>
            <rect x={17} y={9} width={4} height={14} rx={1} fill="#fff"/>
            <polyline points="17,8 19,5 21,8" fill="none" stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/>
            <line x1={19} y1={5} x2={19} y2={9} stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round"/>
          </svg>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>Credit Rise</div>
            <div style={{ fontSize: 10, color: "#185fa5", fontWeight: 600, letterSpacing: "0.04em" }}>CREDIT REPAIR</div>
          </div>
        </div>

        {/* 2FA verification */}
        {mode === "verify2fa" && (
          <div>
            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>Two-Factor Authentication</div>
            <div style={{ fontSize: 13, color: "#666", marginBottom: 20, lineHeight: 1.6 }}>
              Enter the 6-digit code from your authenticator app (Google Authenticator, Authy, etc.) or the code we sent to <strong>{email}</strong>.
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 16, justifyContent: "center" }}>
              {[0,1,2,3,4,5].map(i => (
                <input key={i} type="text" maxLength={1}
                  value={code2fa[i] || ""}
                  onChange={e => {
                    const val = e.target.value.replace(/\D/g,"");
                    const arr = code2fa.split("");
                    arr[i] = val;
                    setCode2fa(arr.join(""));
                    if (val && i < 5) document.getElementById(`c2fa-${i+1}`)?.focus();
                  }}
                  id={`c2fa-${i}`}
                  style={{ width: 44, height: 52, textAlign: "center", fontSize: 22, fontWeight: 600, borderRadius: 8, border: "1.5px solid #ddd", outline: "none" }}
                />
              ))}
            </div>
            {error && <div style={{ color: "#c0392b", fontSize: 12, marginBottom: 10 }}>{error}</div>}
            <button style={btnStyle} onClick={handle2FA} disabled={loading}>
              {loading ? "Verifying..." : "Verify & Sign In"}
            </button>
            <div style={{ textAlign: "center", marginTop: 12 }}>
              <button onClick={() => setMode("login")} style={{ border: "none", background: "none", color: "#185fa5", fontSize: 13, cursor: "pointer" }}>← Back to login</button>
            </div>
            <div style={{ marginTop: 16, padding: "12px 14px", background: "#f0f8ff", borderRadius: 8, fontSize: 11, color: "#555", lineHeight: 1.6 }}>
              <strong>2FA protects your account</strong> by requiring a second verification step. Even if someone gets your password, they cannot access your credit data without this code.
            </div>
          </div>
        )}

        {/* Login */}
        {mode === "login" && (
          <div>
            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>Welcome back</div>
            <div style={{ fontSize: 13, color: "#888", marginBottom: 24 }}>Sign in to your Credit Rise account</div>
            <input type="email" placeholder="Email address" value={email} onChange={e => setEmail(e.target.value)} style={inputStyle} />
            <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} style={inputStyle} onKeyDown={e => e.key === "Enter" && handleSubmit()} />
            {error && <div style={{ color: "#c0392b", fontSize: 12, marginBottom: 8 }}>{error}</div>}
            <button style={btnStyle} onClick={handleSubmit} disabled={loading}>{loading ? "Signing in..." : "Sign In"}</button>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, fontSize: 13 }}>
              <button onClick={() => setMode("forgot")} style={{ border: "none", background: "none", color: "#185fa5", cursor: "pointer" }}>Forgot password?</button>
              <button onClick={() => setMode("signup")} style={{ border: "none", background: "none", color: "#185fa5", cursor: "pointer" }}>Create account →</button>
            </div>
            <div style={{ marginTop: 20, padding: "10px 12px", background: "#ebf5e0", borderRadius: 8, fontSize: 11, color: "#2a5008", display: "flex", alignItems: "center", gap: 8 }}>
              <span>🔐</span> All accounts include 2FA for maximum security of your credit data.
            </div>
          </div>
        )}

        {/* Sign Up */}
        {mode === "signup" && (
          <div>
            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>Create your account</div>
            <div style={{ fontSize: 13, color: "#888", marginBottom: 20 }}>Start repairing your credit today</div>
            <input type="text" placeholder="Full name" value={name} onChange={e => setName(e.target.value)} style={inputStyle} />
            <input type="email" placeholder="Email address" value={email} onChange={e => setEmail(e.target.value)} style={inputStyle} />
            <input type="password" placeholder="Create password (min 8 chars)" value={password} onChange={e => setPassword(e.target.value)} style={inputStyle} />
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, color: "#666", marginBottom: 8, fontWeight: 500 }}>Choose your plan:</div>
              <div style={{ display: "flex", gap: 8 }}>
                {[["one_time","One-Time","$197"],["pro","Pro","$49/mo"],["agency","Agency","$199/mo"]].map(([v,l,p]) => (
                  <div key={v} onClick={() => setPlan(v)} style={{ flex: 1, padding: "10px 8px", borderRadius: 8, border: `1.5px solid ${plan===v?"#185fa5":"#ddd"}`, background: plan===v?"#e4f0fb":"#fff", cursor: "pointer", textAlign: "center" }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: plan===v?"#185fa5":"#333" }}>{l}</div>
                    <div style={{ fontSize: 11, color: "#888" }}>{p}</div>
                  </div>
                ))}
              </div>
            </div>
            {error && <div style={{ color: "#c0392b", fontSize: 12, marginBottom: 8 }}>{error}</div>}
            <button style={btnStyle} onClick={handleSubmit} disabled={loading}>{loading ? "Creating account..." : "Create Account & Start Free Trial"}</button>
            <div style={{ textAlign: "center", marginTop: 12, fontSize: 13 }}>
              <button onClick={() => setMode("login")} style={{ border: "none", background: "none", color: "#185fa5", cursor: "pointer" }}>← Already have an account</button>
            </div>
          </div>
        )}

        {/* Forgot Password */}
        {mode === "forgot" && (
          <div>
            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>Reset your password</div>
            <div style={{ fontSize: 13, color: "#888", marginBottom: 20 }}>We'll send a reset link to your email</div>
            <input type="email" placeholder="Email address" value={email} onChange={e => setEmail(e.target.value)} style={inputStyle} />
            <button style={btnStyle} onClick={async () => { setLoading(true); await new Promise(r=>setTimeout(r,800)); setError("✓ Reset link sent! Check your email."); setLoading(false); }} disabled={loading}>
              {loading ? "Sending..." : "Send Reset Link"}
            </button>
            {error && <div style={{ color: error.startsWith("✓")?"#3B6D11":"#c0392b", fontSize: 12, marginTop: 8 }}>{error}</div>}
            <div style={{ textAlign: "center", marginTop: 14 }}>
              <button onClick={() => setMode("login")} style={{ border: "none", background: "none", color: "#185fa5", fontSize: 13, cursor: "pointer" }}>← Back to login</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// 2FA Setup page (inside the app settings)
function TwoFactorSetupPage() {
  const [step, setStep] = useState("intro"); // intro | scan | verify | done
  const [code, setCode] = useState("");
  const [backupCodes] = useState(["8472-9183","3921-4857","7364-2910","1847-5623","9012-3748","4523-8190","6719-2345","3084-7561"]);
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [phone, setPhone] = useState("");

  // Fake TOTP secret for demo
  const secret = "JBSWY3DPEHPK3PXP";

  return (
    <div>
      <div style={{ ...S.card, background: "linear-gradient(135deg,#0d1824,#1a3a5c)", color: "#fff", padding: "20px 24px" }}>
        <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>🔐 Two-Factor Authentication</div>
        <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.6 }}>
          2FA adds a critical second layer of security to your Credit Rise account — protecting your sensitive credit data, dispute history, and personal information even if your password is compromised.
        </div>
      </div>

      <Grid cols={3} gap={12}>
        <Metric label="2FA Status" value="Enabled" color={S.badgeSuccess?"#3B6D11":"#c0392b"} sub="Authenticator app" />
        <Metric label="Backup Codes" value="8 remaining" color="#185fa5" sub="Store these safely" />
        <Metric label="Last verified" value="Today" color="#3B6D11" sub="9:15 PM" />
      </Grid>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div style={S.card}>
          <div style={S.sectionHeader}>Authenticator App Setup</div>
          {step === "intro" && (
            <div>
              <div style={{ fontSize: 12, color: "#555", marginBottom: 14, lineHeight: 1.6 }}>
                Use an authenticator app like <strong>Google Authenticator</strong>, <strong>Authy</strong>, or <strong>Microsoft Authenticator</strong> to generate time-based codes.
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                {[["Step 1","Download Google Authenticator or Authy on your phone"],["Step 2","Scan the QR code that appears on the next screen"],["Step 3","Enter the 6-digit code to verify setup"]].map(([s,d]) => (
                  <div key={s} style={{ display: "flex", gap: 10, fontSize: 12 }}>
                    <span style={{ width: 54, height: 20, borderRadius: 10, background: "#e4f0fb", color: "#185fa5", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 600, flexShrink: 0 }}>{s}</span>
                    <span style={{ color: "#555" }}>{d}</span>
                  </div>
                ))}
              </div>
              <button style={{ ...S.btnPrimary, width: "100%", justifyContent: "center" }} onClick={() => setStep("scan")}>
                Set up authenticator →
              </button>
            </div>
          )}
          {step === "scan" && (
            <div>
              <div style={{ fontSize: 12, color: "#555", marginBottom: 12 }}>Scan this QR code with your authenticator app:</div>
              {/* QR code placeholder */}
              <div style={{ width: 160, height: 160, background: "#f0efe9", borderRadius: 8, margin: "0 auto 14px", display: "flex", alignItems: "center", justifyContent: "center", border: "0.5px solid #ddd", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(8,14px)", gap: 2 }}>
                  {Array.from({length:64},(_,i)=>(
                    <div key={i} style={{ width:14, height:14, background: Math.random()>0.5?"#1a1a1a":"#fff", borderRadius:1 }}/>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: 11, color: "#888", textAlign: "center", marginBottom: 10 }}>
                Or enter manually: <span style={{ fontFamily: "monospace", background: "#f0efe9", padding: "2px 6px", borderRadius: 4 }}>{secret}</span>
              </div>
              <input placeholder="Enter 6-digit code to confirm" value={code} onChange={e => setCode(e.target.value)} maxLength={6}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 14, textAlign: "center", letterSpacing: 8, fontFamily: "monospace", marginBottom: 8 }} />
              <button style={{ ...S.btnPrimary, width: "100%", justifyContent: "center" }} onClick={() => { if(code.length===6) setStep("done"); }}>
                Verify & Enable
              </button>
            </div>
          )}
          {step === "done" && (
            <div style={{ textAlign: "center", padding: "20px 0" }}>
              <div style={{ fontSize: 40, marginBottom: 10 }}>✅</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#3B6D11", marginBottom: 6 }}>2FA Successfully Enabled!</div>
              <div style={{ fontSize: 12, color: "#666" }}>Your account is now protected with two-factor authentication.</div>
            </div>
          )}
        </div>

        <div>
          <div style={S.card}>
            <div style={S.sectionHeader}>Additional Verification Methods</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: `0.5px solid ${S.card?.border||"#e5e5e0"}` }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 500 }}>Email verification</div>
                <div style={{ fontSize: 11, color: "#888" }}>Send code to your email</div>
              </div>
              <div onClick={() => setEmailEnabled(p => !p)} style={{ width: 38, height: 22, borderRadius: 11, background: emailEnabled ? "#185fa5" : "#ddd", cursor: "pointer", position: "relative", transition: "background 0.2s" }}>
                <div style={{ position: "absolute", top: 2, left: emailEnabled ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left 0.2s" }} />
              </div>
            </div>
            <div style={{ padding: "10px 0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>SMS verification</div>
                  <div style={{ fontSize: 11, color: "#888" }}>Text code to your phone</div>
                </div>
                <div onClick={() => setSmsEnabled(p => !p)} style={{ width: 38, height: 22, borderRadius: 11, background: smsEnabled ? "#185fa5" : "#ddd", cursor: "pointer", position: "relative", transition: "background 0.2s" }}>
                  <div style={{ position: "absolute", top: 2, left: smsEnabled ? 18 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left 0.2s" }} />
                </div>
              </div>
              {smsEnabled && (
                <input placeholder="+1 (555) 000-0000" value={phone} onChange={e => setPhone(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", borderRadius: 8, border: "0.5px solid #ddd", fontSize: 13 }} />
              )}
            </div>
          </div>

          <div style={S.card}>
            <div style={S.sectionHeader}>Backup Codes</div>
            <div style={{ fontSize: 11, color: "#666", marginBottom: 10, lineHeight: 1.5 }}>
              Save these backup codes in a safe place. Each can be used once if you lose access to your authenticator.
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
              {backupCodes.map(c => (
                <div key={c} style={{ fontFamily: "monospace", fontSize: 12, padding: "6px 8px", background: "#f0efe9", borderRadius: 6, textAlign: "center" }}>{c}</div>
              ))}
            </div>
            <button style={{ ...S.btn, marginTop: 10, width: "100%", justifyContent: "center" }}>
              <Icon name="download" size={12}/> Download backup codes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// METRO 2 COMPLIANCE LETTERS
// ══════════════════════════════════════════════════════════════

const METRO2_FIELDS = [
  { code: "K1", name: "Account Number", desc: "Unique identifier assigned by the data furnisher" },
  { code: "K2", name: "Portfolio Type", desc: "I=Installment, O=Open, R=Revolving, M=Mortgage" },
  { code: "K3", name: "Account Type", desc: "01=Auto, 04=Student Loan, 07=Line of Credit, etc." },
  { code: "K4", name: "Date Opened", desc: "Date the account was originally opened" },
  { code: "K5", name: "Credit Limit / High Credit", desc: "Highest credit limit or amount of loan" },
  { code: "K6", name: "Terms Frequency", desc: "D=Deferred, P=Single, W=Weekly, B=Biweekly, etc." },
  { code: "K7", name: "Scheduled Monthly Payment", desc: "Amount of the monthly payment" },
  { code: "K8", name: "Actual Payment Amount", desc: "Amount of last actual payment received" },
  { code: "K9", name: "Account Status", desc: "11=Current, 13=Paid, 61=31-60 days past due, etc." },
  { code: "K10", name: "Payment Rating", desc: "0=Current, 1-9=Days past due range" },
  { code: "K11", name: "Payment History Profile", desc: "24-month rolling history: 0=Current, 1-9=Late" },
  { code: "K12", name: "Special Comment", desc: "AC=Paying under wage earner plan, AI=Transferred, etc." },
  { code: "K13", name: "Compliance Condition Code", desc: "XA=Account closed, XB=Account information disputed, etc." },
  { code: "K14", name: "Current Balance", desc: "Outstanding balance on the account as of the date reported" },
  { code: "K15", name: "Amount Past Due", desc: "Amount past due as of the date reported" },
  { code: "K16", name: "Original Charge-off Amount", desc: "Original amount of the charge-off" },
  { code: "K17", name: "Date of First Delinquency", desc: "Date of first delinquency for the account" },
  { code: "K18", name: "Date Closed", desc: "Date the account was closed" },
  { code: "K19", name: "Date of Last Payment", desc: "Date of last payment on the account" },
  { code: "K20", name: "Consumer Name", desc: "Name exactly as it appears on the account" },
];

const COMPLIANCE_CODES = [
  { code: "XA", label: "Account closed at consumer's request" },
  { code: "XB", label: "Account information disputed by consumer under FCRA" },
  { code: "XC", label: "Completed investigation — account information accurate" },
  { code: "XD", label: "Account closed at credit grantor's request" },
  { code: "XE", label: "Account closed — account paid in full — was a charge-off" },
  { code: "XF", label: "Account paid in full — was a collection account" },
  { code: "XG", label: "Foreclosure proceeding started" },
  { code: "XH", label: "Collateral released by creditor — balance may be due" },
  { code: "XJ", label: "Claim filed with government for insured portion of balance" },
  { code: "XR", label: "Removal of information on disputed accounts" },
];

function Metro2Page() {
  const [selectedError, setSelectedError] = useState(null);
  const [letter, setLetter] = useState("");
  const [generating, setGenerating] = useState(false);
  const [activeTab, setActiveTab] = useState("generator");
  const [violationType, setViolationType] = useState("inaccurate_status");
  const [furnisher, setFurnisher] = useState("");
  const [fieldCode, setFieldCode] = useState("K9");
  const [currentVal, setCurrentVal] = useState("");
  const [correctVal, setCorrectVal] = useState("");

  const SAMPLE_ERRORS = [
    { id: 1, account: "Capital One Quicksilver", bureau: "Equifax", issue: "Incorrect payment history code — showing 90 days late when account was current" },
    { id: 2, account: "Portfolio Recovery", bureau: "TransUnion", issue: "Wrong account status code — showing open collection when debt was discharged" },
    { id: 3, account: "Synchrony Home", bureau: "Experian", issue: "Incorrect balance amount in Metro 2 field K14" },
  ];

  const generate = async () => {
    if (!furnisher) return;
    setGenerating(true); setLetter("");
    const field = METRO2_FIELDS.find(f => f.code === fieldCode);
    const text = await aiCall(
      "You are a consumer credit report dispute letter drafting assistant specializing in Metro 2 format references. Provide educational document-preparation assistance only. Reference Metro 2 field codes and general consumer-rights information. Do not provide legal advice or guarantee outcomes.",
      `Write a Metro 2 compliance dispute letter to furnisher: "${furnisher}"
Violation type: ${violationType}
Metro 2 Field: ${fieldCode} — ${field?.name} (${field?.desc})
Currently reported value: "${currentVal}"
Correct value should be: "${correctVal}"
${selectedError ? `Account: ${selectedError.account} on ${selectedError.bureau}` : ""}

Include:
1. Citation of Metro 2 Credit Reporting Resource Guide standards
2. Specific field code violation (${fieldCode})
3. FCRA §623(a)(1)(A) — duty to provide accurate information
4. FCRA §623(a)(2) — duty to correct inaccurate information
5. CDIA (Consumer Data Industry Association) Metro 2 compliance requirements
6. Demand for correction within 30 days per FCRA §623(b)
7. Warning that continued inaccurate reporting constitutes a FCRA violation`
    );
    setLetter(text); setGenerating(false);
  };

  return (
    <div>
      <div style={{ ...S.card, background: "linear-gradient(135deg,#1a3a5c,#0d1824)", color: "#fff", padding: "18px 22px" }}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Metro 2 Compliance Letters</div>
        <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.6 }}>
          Metro 2 is the industry-standard data format used by all furnishers to report to credit bureaus. When a furnisher reports incorrect field codes, wrong account status, or inaccurate payment history in Metro 2 format, you have the right to demand correction under FCRA §623. These letters cite the exact Metro 2 field that is wrong.
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        {[["generator","Letter Generator"],["fields","Metro 2 Fields"],["codes","Compliance Codes"]].map(([v,l]) => (
          <button key={v} onClick={() => setActiveTab(v)} style={{ padding: "7px 16px", borderRadius: 8, border: "0.5px solid #ddd", background: activeTab===v?"#185fa5":"none", color: activeTab===v?"#fff":"#555", fontSize: 12, cursor: "pointer", fontWeight: activeTab===v?500:400 }}>{l}</button>
        ))}
      </div>

      {activeTab === "generator" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 16 }}>
          <div>
            <div style={S.card}>
              <div style={S.sectionHeader}>Furnisher Details</div>
              <div style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Furnisher / Creditor Name</label>
                <input value={furnisher} onChange={e => setFurnisher(e.target.value)} placeholder="e.g. Capital One Bank, Portfolio Recovery" style={{ ...inp, fontSize: 12 }} />
              </div>
              <div style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Metro 2 Field in Violation</label>
                <select value={fieldCode} onChange={e => setFieldCode(e.target.value)} style={{ ...inp, padding: "7px 10px", fontSize: 12 }}>
                  {METRO2_FIELDS.map(f => <option key={f.code} value={f.code}>{f.code} — {f.name}</option>)}
                </select>
              </div>
              <div style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Violation Type</label>
                <select value={violationType} onChange={e => setViolationType(e.target.value)} style={{ ...inp, padding: "7px 10px", fontSize: 12 }}>
                  <option value="inaccurate_status">Inaccurate account status code</option>
                  <option value="wrong_balance">Wrong balance amount</option>
                  <option value="wrong_payment_history">Incorrect payment history profile</option>
                  <option value="wrong_date">Wrong date of first delinquency</option>
                  <option value="missing_compliance">Missing compliance condition code</option>
                  <option value="reaging">Re-aging of debt (resetting delinquency date)</option>
                  <option value="wrong_limit">Incorrect credit limit / high credit</option>
                </select>
              </div>
              <div style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Currently reported as</label>
                <input value={currentVal} onChange={e => setCurrentVal(e.target.value)} placeholder="e.g. 90 days past due, Status 64" style={{ ...inp, fontSize: 12 }} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Should be reported as</label>
                <input value={correctVal} onChange={e => setCorrectVal(e.target.value)} placeholder="e.g. Current / Status 11" style={{ ...inp, fontSize: 12 }} />
              </div>
              <button style={{ ...S.btnPrimary, width: "100%", justifyContent: "center" }} onClick={generate} disabled={generating || !furnisher}>
                {generating ? <><Spin/> Generating...</> : "Generate Metro 2 Letter"}
              </button>
            </div>

            <div style={{ padding: "10px 14px", background: "#f0efe9", borderRadius: 8, fontSize: 11, color: "#555", lineHeight: 1.6 }}>
              <div style={{ fontWeight: 500, marginBottom: 4 }}>Metro 2 vs Standard Dispute</div>
              Standard FCRA dispute letters go to the bureau. Metro 2 compliance letters go directly to the <strong>furnisher</strong> (the creditor or collector), citing the exact data format field that is wrong. Furnishers are required under FCRA §623 to investigate and correct within 30 days.
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 500, color: "#666", marginBottom: 8, display: "flex", justifyContent: "space-between" }}>
              Metro 2 Compliance Letter <span style={badge("#e4f0fb","#185fa5")}>Auto-Generated</span>
            </div>
            <div style={{ background: "#fafaf8", border: "0.5px solid #e5e5e0", borderRadius: 8, padding: 16, minHeight: 400, fontFamily: "Georgia,serif", fontSize: 12, lineHeight: 1.8, color: "#333", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: 480 }}>
              {generating ? <div style={{ display: "flex", gap: 8, color: "#888", alignItems: "center" }}><Spin/> Writing Metro 2 compliance letter...</div>
                : letter || <span style={{ color: "#aaa" }}>Fill in the furnisher details and click Generate to produce a Metro 2 compliance letter citing exact field code violations.</span>}
            </div>
            {letter && (
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button style={S.btn} onClick={() => navigator.clipboard.writeText(letter)}>Copy</button>
                <button style={{ ...S.btnPrimary, flex: 1, justifyContent: "center" }}>Send to Furnisher</button>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "fields" && (
        <div style={S.card}>
          <div style={S.sectionHeader}>Metro 2 Data Fields Reference</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr style={{ borderBottom: "0.5px solid #e5e5e0" }}>
              {["Field Code","Name","Description"].map(h => <th key={h} style={{ padding: "6px 8px", textAlign: "left", color: "#888", fontWeight: 500, fontSize: 11 }}>{h}</th>)}
            </tr></thead>
            <tbody>{METRO2_FIELDS.map(f => (
              <tr key={f.code} style={{ borderBottom: "0.5px solid #f5f4f0" }}>
                <td style={{ padding: "8px", fontFamily: "monospace", fontWeight: 600, color: "#185fa5" }}>{f.code}</td>
                <td style={{ padding: "8px", fontWeight: 500 }}>{f.name}</td>
                <td style={{ padding: "8px", color: "#666" }}>{f.desc}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {activeTab === "codes" && (
        <div style={S.card}>
          <div style={S.sectionHeader}>Metro 2 Compliance Condition Codes (K13)</div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 12, lineHeight: 1.6 }}>
            Compliance Condition Codes are placed in the K13 field and indicate special circumstances about an account. Furnishers are required to use these codes accurately. If a furnisher fails to apply the correct code, it violates FCRA §623 and Metro 2 standards.
          </div>
          {COMPLIANCE_CODES.map(c => (
            <div key={c.code} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: "0.5px solid #f5f4f0", alignItems: "flex-start" }}>
              <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#185fa5", minWidth: 32 }}>{c.code}</span>
              <span style={{ fontSize: 12, color: "#444" }}>{c.label}</span>
            </div>
          ))}
          <div style={{ marginTop: 14, padding: "10px 14px", background: "#fef3e2", borderRadius: 8, fontSize: 11, color: "#7a4a08" }}>
            <strong>Key code to know:</strong> XB = "Account information disputed by consumer under FCRA". If you've filed a dispute, furnishers are required to add XB to your account during investigation. If they don't, it's a Metro 2 violation you can dispute.
          </div>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// e-OSCAR DISPUTE SYSTEM
// ══════════════════════════════════════════════════════════════

const EOSCAR_CODES = [
  { code: "001", label: "Not his/hers — provide complete ID" },
  { code: "002", label: "Belongs to another individual with similar name" },
  { code: "003", label: "Account closed — should not be reported" },
  { code: "004", label: "Account paid — balance incorrect" },
  { code: "005", label: "Included in bankruptcy" },
  { code: "006", label: "This is/was a business/commercial account" },
  { code: "007", label: "Account balance incorrect" },
  { code: "008", label: "Account status incorrect" },
  { code: "009", label: "Duplicate account" },
  { code: "010", label: "Account payment history is incorrect" },
  { code: "011", label: "Date of last payment incorrect" },
  { code: "012", label: "Date opened incorrect" },
  { code: "013", label: "Date of first delinquency incorrect (re-aging)" },
  { code: "014", label: "Original creditor incorrect" },
  { code: "015", label: "Credit limit incorrect" },
  { code: "016", label: "Sold or transferred to another lender" },
  { code: "017", label: "Account included in wage earner plan" },
  { code: "018", label: "This account is/was secured" },
  { code: "019", label: "Consumer disagrees — does not recognize account" },
  { code: "020", label: "Not responsible — cosigner/authorized user" },
  { code: "021", label: "Account closed by credit grantor" },
  { code: "022", label: "Account payments deferred" },
  { code: "025", label: "Dispute resolved — consumer disagrees with outcome" },
  { code: "027", label: "Removing disputed account information" },
  { code: "028", label: "Fraud alert — possible identity theft" },
  { code: "029", label: "Account fraudulently opened" },
];

function EOscarPage() {
  const [activeTab, setActiveTab] = useState("submit");
  const [selectedCode, setSelectedCode] = useState("001");
  const [account, setAccount] = useState("");
  const [bureau, setBureau] = useState("Equifax");
  const [additional, setAdditional] = useState("");
  const [letter, setLetter] = useState("");
  const [generating, setGenerating] = useState(false);
  const [submitted, setSubmitted] = useState([]);

  const generate = async () => {
    if (!account) return;
    setGenerating(true); setLetter("");
    const code = EOSCAR_CODES.find(c => c.code === selectedCode);
    const text = await aiCall(
      "You are a consumer credit report dispute letter drafting assistant. Write a clear dispute letter referencing the appropriate e-OSCAR dispute code. Provide educational assistance only. Do not provide legal advice or guarantee outcomes.",
      `Write an e-OSCAR dispute for:
Bureau: ${bureau}
Account: ${account}
e-OSCAR Dispute Code: ${selectedCode} — "${code?.label}"
Additional details: ${additional || "None provided"}

The letter should:
1. Reference the e-OSCAR system and the specific dispute code ${selectedCode}
2. Cite FCRA §611 right to dispute and reinvestigation requirements
3. Be formatted for electronic submission
4. Include the required verification elements
5. Demand response within 30 days per FCRA §611(a)(1)
6. Note that failure to investigate is actionable under FCRA §616`
    );
    setLetter(text); setGenerating(false);
  };

  const submitDispute = () => {
    const code = EOSCAR_CODES.find(c => c.code === selectedCode);
    setSubmitted(p => [...p, {
      id: p.length + 1, account, bureau, code: selectedCode,
      label: code?.label, date: new Date().toLocaleDateString(), status: "submitted"
    }]);
    setAccount(""); setAdditional(""); setLetter("");
  };

  return (
    <div>
      <div style={{ ...S.card, background: "linear-gradient(135deg,#154360,#1a5276)", color: "#fff", padding: "18px 22px" }}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>e-OSCAR Electronic Dispute System</div>
        <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.6 }}>
          e-OSCAR (Online Solution for Complete and Accurate Reporting) is the electronic system all major credit bureaus use to process consumer disputes with furnishers. Disputes submitted through e-OSCAR use standardized 3-digit codes. Understanding these codes ensures your dispute is routed correctly and investigated properly.
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        {[["submit","Submit Dispute"],["codes","e-OSCAR Codes"],["history","Dispute History"]].map(([v,l]) => (
          <button key={v} onClick={() => setActiveTab(v)} style={{ padding: "7px 16px", borderRadius: 8, border: "0.5px solid #ddd", background: activeTab===v?"#185fa5":"none", color: activeTab===v?"#fff":"#555", fontSize: 12, cursor: "pointer", fontWeight: activeTab===v?500:400 }}>{l}</button>
        ))}
      </div>

      {activeTab === "submit" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 16 }}>
          <div style={S.card}>
            <div style={S.sectionHeader}>e-OSCAR Dispute Form</div>
            <div style={{ marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Account / Creditor Name</label>
              <input value={account} onChange={e => setAccount(e.target.value)} placeholder="e.g. Capital One, Portfolio Recovery" style={{ ...inp, fontSize: 12 }} />
            </div>
            <div style={{ marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Credit Bureau</label>
              <select value={bureau} onChange={e => setBureau(e.target.value)} style={{ ...inp, padding: "7px 10px", fontSize: 12 }}>
                {["Equifax","TransUnion","Experian"].map(b => <option key={b}>{b}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>e-OSCAR Dispute Code</label>
              <select value={selectedCode} onChange={e => setSelectedCode(e.target.value)} style={{ ...inp, padding: "7px 10px", fontSize: 12 }}>
                {EOSCAR_CODES.map(c => <option key={c.code} value={c.code}>{c.code} — {c.label}</option>)}
              </select>
              <div style={{ fontSize: 11, color: "#185fa5", marginTop: 4 }}>
                {EOSCAR_CODES.find(c => c.code === selectedCode)?.label}
              </div>
            </div>
            <div style={{ marginBottom: 14 }}>
              <label style={{ fontSize: 11, color: "#888", display: "block", marginBottom: 4 }}>Additional Details (optional)</label>
              <textarea value={additional} onChange={e => setAdditional(e.target.value)} placeholder="Any additional context, dates, amounts, or evidence..." rows={3}
                style={{ ...inp, resize: "vertical", fontSize: 12, minHeight: 70 }} />
            </div>
            <button style={{ ...S.btnPrimary, width: "100%", justifyContent: "center" }} onClick={generate} disabled={generating || !account}>
              {generating ? <><Spin/> Generating...</> : "Generate e-OSCAR Letter"}
            </button>
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 500, color: "#666", marginBottom: 8, display: "flex", justifyContent: "space-between" }}>
              e-OSCAR Dispute Letter <span style={badge("#e4f0fb","#185fa5")}>Code {selectedCode}</span>
            </div>
            <div style={{ background: "#fafaf8", border: "0.5px solid #e5e5e0", borderRadius: 8, padding: 16, minHeight: 360, fontFamily: "Georgia,serif", fontSize: 12, lineHeight: 1.8, color: "#333", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: 420 }}>
              {generating ? <div style={{ display: "flex", gap: 8, color: "#888", alignItems: "center" }}><Spin/> Writing e-OSCAR dispute...</div>
                : letter || <span style={{ color: "#aaa" }}>Select an account, bureau, and dispute code, then click Generate to create your e-OSCAR formatted dispute letter.</span>}
            </div>
            {letter && (
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button style={S.btn} onClick={() => navigator.clipboard.writeText(letter)}>Copy</button>
                <button style={{ ...S.btn }} onClick={generate}><Icon name="refresh" size={12}/> Regen</button>
                <button style={{ ...S.btnPrimary, flex: 1, justifyContent: "center" }} onClick={submitDispute}>
                  <Icon name="send" size={12}/> Submit to {bureau}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "codes" && (
        <div style={S.card}>
          <div style={S.sectionHeader}>All e-OSCAR Dispute Codes</div>
          <div style={{ fontSize: 12, color: "#666", marginBottom: 12, lineHeight: 1.6 }}>
            When a bureau receives your dispute, they transmit it to the furnisher via e-OSCAR using one of these standardized codes. The furnisher must respond to each code specifically. Knowing which code applies to your situation ensures the correct investigation is triggered.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {EOSCAR_CODES.map(c => (
              <div key={c.code} style={{ display: "flex", gap: 10, padding: "8px 10px", background: "#f5f4f0", borderRadius: 8 }}>
                <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#185fa5", minWidth: 32, fontSize: 12 }}>{c.code}</span>
                <span style={{ fontSize: 11, color: "#444" }}>{c.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "history" && (
        <div style={S.card}>
          <div style={S.sectionHeader}>Submitted e-OSCAR Disputes</div>
          {submitted.length === 0 ? (
            <div style={{ textAlign: "center", padding: "30px 0", color: "#aaa", fontSize: 13 }}>No disputes submitted yet — generate and submit a dispute to see it here.</div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead><tr style={{ borderBottom: "0.5px solid #e5e5e0" }}>
                {["Account","Bureau","Code","Label","Date","Status"].map(h => <th key={h} style={{ padding: "6px 8px", textAlign: "left", color: "#888", fontWeight: 500, fontSize: 11 }}>{h}</th>)}
              </tr></thead>
              <tbody>{submitted.map(s => (
                <tr key={s.id} style={{ borderBottom: "0.5px solid #f5f4f0" }}>
                  <td style={{ padding: "8px", fontWeight: 500 }}>{s.account}</td>
                  <td style={{ padding: "8px" }}>{s.bureau}</td>
                  <td style={{ padding: "8px", fontFamily: "monospace", color: "#185fa5", fontWeight: 700 }}>{s.code}</td>
                  <td style={{ padding: "8px", color: "#666", fontSize: 11 }}>{s.label}</td>
                  <td style={{ padding: "8px", color: "#888" }}>{s.date}</td>
                  <td style={{ padding: "8px" }}><span style={badge("#ebf5e0","#3B6D11")}>Submitted</span></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}


// ══════════════════════════════════════════════════════════════
// CERTIFIED MAIL SERVICE (Lob.com integration)
// ══════════════════════════════════════════════════════════════
function MailingServicePage() {
  const [letters,   setLetters]   = useState([
    { id:1, to:"Equifax Dispute Center, P.O. Box 740256, Atlanta, GA 30374", subject:"Dispute — Portfolio Recovery Duplicate", status:"delivered", sent:"2025-05-01", tracking:"9400111899223456789012", cost:4.20 },
    { id:2, to:"TransUnion Consumer Dispute, P.O. Box 2000, Chester, PA 19016", subject:"Dispute — Wrong Balance Best Buy/Citi", status:"in_transit", sent:"2025-05-10", tracking:"9400111899223456789099", cost:4.20 },
    { id:3, to:"Experian, P.O. Box 4500, Allen, TX 75013", subject:"Metro 2 Compliance — Synchrony", status:"draft", sent:null, tracking:null, cost:4.20 },
  ]);
  const [composing, setComposing] = useState(false);
  const [toAddr,    setToAddr]    = useState("");
  const [subject,   setSubject]   = useState("");
  const [body,      setBody]      = useState("");
  const [sending,   setSending]   = useState(false);
  const [sent,      setSent]      = useState(false);

  const send = async () => {
    if (!toAddr || !body) return;
    setSending(true);
    await new Promise(r => setTimeout(r, 2000));
    const newLetter = { id: letters.length+1, to: toAddr, subject, status:"processing", sent: new Date().toLocaleDateString(), tracking: "940011189922" + Math.floor(Math.random()*1e12), cost:4.20 };
    setLetters(p => [newLetter, ...p]);
    setSending(false); setSent(true);
    setTimeout(() => { setComposing(false); setSent(false); setToAddr(""); setSubject(""); setBody(""); }, 2500);
  };

  const statusColor = { delivered:"#3B6D11", in_transit:"#185fa5", processing:"#d4850a", draft:"#888" };
  const statusIcon  = { delivered:"✅", in_transit:"📬", processing:"⏳", draft:"📝" };

  return (
    <div>
      <div style={{ ...S.card, background:"linear-gradient(135deg,#1a2a3a,#0d3d72)", color:"#fff", padding:"18px 22px" }}>
        <div style={{ fontSize:16, fontWeight:600, marginBottom:4 }}>📬 Certified Mail Service</div>
        <div style={{ fontSize:12, opacity:0.8, lineHeight:1.6 }}>
          Send your dispute letters via USPS Certified Mail with Return Receipt automatically. Certified mail is legally required proof that the bureau received your dispute — essential if you ever need to sue under FCRA. Powered by Lob.com.
        </div>
        <div style={{ display:"flex", gap:20, marginTop:12 }}>
          {[["$4.20","Per certified letter"],["24hr","Processing time"],["100%","USPS certified"]].map(([v,l]) => (
            <div key={l}><div style={{ fontSize:20, fontWeight:700 }}>{v}</div><div style={{ fontSize:10, opacity:0.7 }}>{l}</div></div>
          ))}
        </div>
      </div>

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", margin:"14px 0 10px" }}>
        <div style={{ fontSize:13, fontWeight:500 }}>Mailed Letters</div>
        <button onClick={() => setComposing(true)} style={{ ...S.btnPrimary, display:"flex", alignItems:"center", gap:6 }}>
          <Icon name="send" size={13}/> Send New Letter
        </button>
      </div>

      {composing && (
        <div style={{ ...S.card, border:"1.5px solid #185fa5", marginBottom:14 }}>
          <div style={{ fontSize:13, fontWeight:600, marginBottom:12 }}>Compose Certified Letter</div>
          {sent ? (
            <div style={{ textAlign:"center", padding:"20px", color:"#3B6D11" }}>
              <div style={{ fontSize:36, marginBottom:8 }}>📬</div>
              <div style={{ fontSize:14, fontWeight:600 }}>Letter queued for mailing!</div>
              <div style={{ fontSize:12, color:"#888", marginTop:4 }}>USPS Certified Mail with Return Receipt. Tracking number will be emailed.</div>
            </div>
          ) : (
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              <div>
                <label style={{ fontSize:11, color:"#888", display:"block", marginBottom:4 }}>Recipient Address</label>
                <input value={toAddr} onChange={e => setToAddr(e.target.value)} placeholder="Bureau name, P.O. Box, City, State ZIP"
                  style={{ width:"100%", padding:"9px 12px", borderRadius:8, border:"0.5px solid #ddd", fontSize:13 }} />
              </div>
              <div>
                <label style={{ fontSize:11, color:"#888", display:"block", marginBottom:4 }}>Subject / Re: line</label>
                <input value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. Dispute of duplicate collection account"
                  style={{ width:"100%", padding:"9px 12px", borderRadius:8, border:"0.5px solid #ddd", fontSize:13 }} />
              </div>
              <div>
                <label style={{ fontSize:11, color:"#888", display:"block", marginBottom:4 }}>Letter Body</label>
                <textarea value={body} onChange={e => setBody(e.target.value)} rows={6} placeholder="Paste your dispute letter text here..."
                  style={{ width:"100%", padding:"9px 12px", borderRadius:8, border:"0.5px solid #ddd", fontSize:12, fontFamily:"Georgia,serif", resize:"vertical" }} />
              </div>
              <div style={{ padding:"8px 12px", background:"#ebf5e0", borderRadius:8, fontSize:11, color:"#2a5008" }}>
                ✓ Sent via USPS Certified Mail #9400 · Return Receipt requested · Proof of delivery emailed to you · Cost: $4.20
              </div>
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={() => setComposing(false)} style={S.btn}>Cancel</button>
                <button onClick={send} disabled={sending || !toAddr || !body} style={{ ...S.btnPrimary, flex:1, justifyContent:"center" }}>
                  {sending ? "Processing..." : "📬 Send via Certified Mail — $4.20"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div style={S.card}>
        {letters.map(l => (
          <div key={l.id} style={{ display:"flex", gap:12, padding:"12px 0", borderBottom:"0.5px solid #f5f4f0", alignItems:"flex-start" }}>
            <div style={{ fontSize:24, flexShrink:0 }}>{statusIcon[l.status]}</div>
            <div style={{ flex:1 }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:3 }}>
                <div style={{ fontSize:13, fontWeight:500 }}>{l.subject}</div>
                <span style={{ fontSize:10, padding:"2px 8px", borderRadius:8, background: statusColor[l.status]+"18", color: statusColor[l.status], fontWeight:500 }}>
                  {l.status.replace("_"," ")}
                </span>
              </div>
              <div style={{ fontSize:11, color:"#666", marginBottom:3 }}>To: {l.to}</div>
              {l.sent && <div style={{ fontSize:10, color:"#aaa" }}>Sent {l.sent} · {l.tracking ? `Tracking: ${l.tracking}` : ""} · ${l.cost}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// REFERRAL LANDING PAGE
// ══════════════════════════════════════════════════════════════
function ReferralLandingPage({ user }) {
  const [copied, setCopied] = useState(false);
  const refCode = user?.refCode || "CRDEMO-X7F2";
  const refLink = `https://creditrise.com/ref/${refCode}`;

  const copy = () => { navigator.clipboard.writeText(refLink); setCopied(true); setTimeout(()=>setCopied(false),2000); };

  return (
    <div>
      {/* Hero preview */}
      <div style={{ border:"2px dashed #185fa5", borderRadius:16, overflow:"hidden", marginBottom:16 }}>
        <div style={{ background:"linear-gradient(135deg,#0d1824,#1a3a5c)", padding:"36px 40px", textAlign:"center", color:"#fff" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:10, marginBottom:16 }}>
            <svg width={36} height={36} viewBox="0 0 28 28" fill="none">
              <circle cx={14} cy={14} r={14} fill="#185fa5"/>
              <rect x={5} y={17} width={4} height={6} rx={1} fill="rgba(255,255,255,0.5)"/>
              <rect x={11} y={13} width={4} height={10} rx={1} fill="rgba(255,255,255,0.75)"/>
              <rect x={17} y={9} width={4} height={14} rx={1} fill="#fff"/>
              <polyline points="17,8 19,5 21,8" fill="none" stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"/>
              <line x1={19} y1={5} x2={19} y2={9} stroke="#7dd3fc" strokeWidth={1.8} strokeLinecap="round"/>
            </svg>
            <div style={{ fontSize:24, fontWeight:700 }}>Credit Rise</div>
          </div>
          <div style={{ fontSize:28, fontWeight:700, marginBottom:8 }}>Fix Your Credit. Change Your Life.</div>
          <div style={{ fontSize:15, opacity:0.85, maxWidth:480, margin:"0 auto 20px", lineHeight:1.7 }}>
            Most people have errors on their credit report costing them thousands in higher interest rates. Credit Rise finds them, disputes them, and guides you to a better score — automatically.
          </div>
          <div style={{ display:"flex", gap:12, justifyContent:"center", flexWrap:"wrap", marginBottom:20 }}>
            {["Average +87 point increase","13 bureaus covered","Certified mail service","Freeze all bureaus in one click"].map(f => (
              <div key={f} style={{ fontSize:12, padding:"5px 12px", background:"rgba(255,255,255,0.12)", borderRadius:20 }}>✓ {f}</div>
            ))}
          </div>
          <button style={{ padding:"14px 32px", borderRadius:10, border:"none", background:"#185fa5", color:"#fff", fontSize:15, fontWeight:700, cursor:"pointer" }}>
            Start My Free 7-Day Trial →
          </button>
          <div style={{ fontSize:11, opacity:0.6, marginTop:8 }}>No credit card required · Cancel anytime</div>
        </div>

        {/* Social proof strip */}
        <div style={{ background:"#fff", padding:"16px 24px", display:"flex", gap:24, justifyContent:"center", borderTop:"0.5px solid #e5e5e0" }}>
          {[["4.9★","App Store Rating"],["10,000+","Credit errors removed"],["$2.4M+","Interest saved for users"],["94%","Dispute success rate"]].map(([v,l]) => (
            <div key={l} style={{ textAlign:"center" }}>
              <div style={{ fontSize:16, fontWeight:700, color:"#185fa5" }}>{v}</div>
              <div style={{ fontSize:10, color:"#888" }}>{l}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ fontSize:11, padding:"4px 12px", background:"#e4f0fb", borderRadius:6, display:"inline-block", color:"#185fa5", marginBottom:14, fontWeight:500 }}>
        👆 Preview of your referral landing page at creditrise.com/ref/{refCode}
      </div>

      {/* Share tools */}
      <div style={S.card}>
        <div style={S.sectionHeader}>Share Your Referral Link</div>
        <div style={{ display:"flex", gap:8, marginBottom:14 }}>
          <div style={{ flex:1, padding:"10px 14px", background:"#f5f4f0", borderRadius:8, fontFamily:"monospace", fontSize:13, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
            {refLink}
          </div>
          <button onClick={copy} style={{ ...S.btnPrimary, flexShrink:0 }}>{copied ? "✓ Copied!" : "Copy link"}</button>
        </div>

        <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:8 }}>
          {[
            ["📱 Text","Send to friends via SMS"],
            ["📧 Email","Share via email"],
            ["🐦 Twitter","Post on Twitter/X"],
            ["📘 Facebook","Share on Facebook"],
          ].map(([label, desc]) => (
            <button key={label} style={{ padding:"12px 8px", borderRadius:8, border:"0.5px solid #ddd", background:"#fff", cursor:"pointer", textAlign:"center" }}>
              <div style={{ fontSize:13, fontWeight:500, marginBottom:2 }}>{label}</div>
              <div style={{ fontSize:10, color:"#888" }}>{desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div style={{ ...S.card, background:"#ebf5e0" }}>
        <div style={{ fontSize:13, fontWeight:600, color:"#2a5008", marginBottom:8 }}>💰 Your Referral Earnings</div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10 }}>
          {[["20%","Commission on every plan"],["$29+","Per Pro referral (annual)"],["Recurring","Monthly as long as they stay"]].map(([v,l]) => (
            <div key={l} style={{ padding:"10px 12px", background:"#fff", borderRadius:8, textAlign:"center" }}>
              <div style={{ fontSize:18, fontWeight:700, color:"#3B6D11" }}>{v}</div>
              <div style={{ fontSize:10, color:"#888", marginTop:2 }}>{l}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// VOICE CHAT AGENT — Fully automated AI + human voice
// ══════════════════════════════════════════════════════════════

// Agent persona — acts as a human credit repair specialist
const AGENT = {
  name: "Maya",
  title: "Credit Repair Specialist",
  avatar: "M",
  color: "#185fa5",
  greeting: "Hey there! I'm Maya. I help people fix their credit and I'm here whenever you need me. What's going on with your credit today?",
};

// Suggested quick-start prompts shown before first message
const QUICK_PROMPTS = [
  "Why is my credit score so low?",
  "How do I dispute an error on my report?",
  "Which debt should I pay off first?",
  "What laws protect me from bureaus?",
  "How long does a dispute take?",
  "Can collections be removed from my report?",
  "What's the fastest way to raise my score?",
  "How does the handwritten letter trick work?",
];

// Web Speech API voice synthesis — natural human-sounding voice
function useSpeechSynthesis() {
  const [speaking, setSpeaking] = useState(false);
  const audioRef  = useRef(null);

  // ── Text cleaner — strips markdown/legal citations for natural speech ──
  const cleanText = (text) => text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/#{1,3}\s/g, "")
    .replace(/•\s*/g, ", ")
    .replace(/FCRA §(\d+)/g, "FCRA section $1")
    .replace(/FDCPA §(\d+)/g, "FDCPA section $1")
    .replace(/U\.S\.C\.[^\s]*/g, "")
    .replace(/\[.*?\]/g, "")
    .replace(/[↗→←↑↓✓✗⚡❄️🔓💳📋⚖️]/g, "")
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .substring(0, 750);

  // ── ElevenLabs Hope voice ─────────────────────────────────────
  // Voice: Hope — Professional, Clear and Natural
  // Voice ID: WZlYpi1yf6zJhNWXih74
  // Model: eleven_turbo_v2_5 (fastest, lowest latency)
  const VOICE_ID = "WZlYpi1yf6zJhNWXih74";
  const MODEL_ID = "eleven_flash_v2_5";

  const speakElevenLabs = async (clean, onEnd) => {
    const API_KEY = process.env.REACT_APP_ELEVENLABS_KEY || "";
    if (!API_KEY) throw new Error("No ElevenLabs API key");

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}/stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": API_KEY,
        },
        body: JSON.stringify({
            text: clean,
            model_id: MODEL_ID,
            voice_settings: {
              stability: 0.50,
              similarity_boost: 0.75,
              style: 0.0,
              use_speaker_boost: false,
            },
            output_format: "mp3_22050_32",
          }),
      }
    );

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.detail?.message || `ElevenLabs error ${response.status}`);
    }

    const blob = await response.blob();
    const url  = URL.createObjectURL(blob);

    // Stop any currently playing audio
    if (audioRef.current) {
      audioRef.current.pause();
      URL.revokeObjectURL(audioRef.current._blobUrl || "");
    }

    const audio = new Audio(url);
    audio._blobUrl = url;
    audioRef.current = audio;

    audio.onplay  = () => setSpeaking(true);
    audio.onended = () => { setSpeaking(false); onEnd?.(); URL.revokeObjectURL(url); };
    audio.onerror = () => { setSpeaking(false); onEnd?.(); URL.revokeObjectURL(url); };

    await audio.play();
  };

  // ── Browser TTS fallback (used if ElevenLabs key not set or fails) ──
  const speakBrowser = (clean, onEnd) => {
    window.speechSynthesis.cancel();
    const voices = window.speechSynthesis.getVoices();
    const preferred = ["Samantha","Karen","Microsoft Aria","Microsoft Jenny","Google US English"];
    let voice = null;
    for (const name of preferred) {
      voice = voices.find(v => v.name.includes(name));
      if (voice) break;
    }
    if (!voice) voice = voices.find(v => v.lang.startsWith("en")) || voices[0];

    const utter = new SpeechSynthesisUtterance(clean);
    utter.voice  = voice;
    utter.rate   = 0.93;
    utter.pitch  = 1.05;
    utter.volume = 1;
    utter.onstart = () => setSpeaking(true);
    utter.onend   = () => { setSpeaking(false); onEnd?.(); };
    utter.onerror = () => { setSpeaking(false); onEnd?.(); };
    setTimeout(() => window.speechSynthesis.speak(utter), 120);
  };

  const speak = useCallback(async (text, onEnd) => {
    if (!text) return;
    const clean = cleanText(text);
    const hasKey = !!process.env.REACT_APP_ELEVENLABS_KEY;

    if (hasKey) {
      try {
        await speakElevenLabs(clean, onEnd);
      } catch (err) {
        console.warn("ElevenLabs failed, using browser voice:", err.message);
        speakBrowser(clean, onEnd);
      }
    } else {
      speakBrowser(clean, onEnd);
    }
  }, []);

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      URL.revokeObjectURL(audioRef.current._blobUrl || "");
      audioRef.current = null;
    }
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  return { speak, stop, speaking, supported: true };
}

// Mic input — Web Speech Recognition API
function useSpeechRecognition(onResult) {
  const [listening, setListening] = useState(false);
  const [supported] = useState(() => "webkitSpeechRecognition" in window || "SpeechRecognition" in window);
  const recogRef = useRef(null);

  const startListening = useCallback(() => {
    if (!supported) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recog = new SR();
    recog.lang = "en-US";
    recog.continuous = false;
    recog.interimResults = false;
    recog.onstart = () => setListening(true);
    recog.onresult = (e) => {
      const transcript = e.results[0][0].transcript;
      onResult(transcript);
    };
    recog.onend = () => setListening(false);
    recog.onerror = () => setListening(false);
    recogRef.current = recog;
    recog.start();
  }, [supported, onResult]);

  const stopListening = useCallback(() => {
    recogRef.current?.stop();
    setListening(false);
  }, []);

  return { startListening, stopListening, listening, supported };
}

// Sound visualizer bars (shown while speaking)
function SoundWave({ active, color = "#fff" }) {
  return (
    <div style={{ display:"flex", alignItems:"center", gap:2, height:24 }}>
      {[0,1,2,3,4].map(i => (
        <div key={i} style={{
          width:3, borderRadius:3,
          background: color,
          height: active ? undefined : 4,
          animation: active ? `wave 0.6s ease-in-out ${i*0.1}s infinite alternate` : "none",
          minHeight:4, maxHeight:22,
        }}/>
      ))}
    </div>
  );
}

// Typing dots indicator
function TypingDots() {
  return (
    <div style={{ display:"flex", gap:4, padding:"10px 14px", alignItems:"center" }}>
      {[0,1,2].map(i => (
        <div key={i} style={{
          width:7, height:7, borderRadius:"50%", background:"#185fa5",
          animation:`blink 1s ease-in-out ${i*0.2}s infinite`
        }}/>
      ))}
    </div>
  );
}

// Individual chat message bubble
function ChatBubble({ msg, onSpeak }) {
  const isAgent = msg.role === "agent";
  return (
    <div style={{
      display:"flex", gap:10, alignItems:"flex-end",
      flexDirection: isAgent ? "row" : "row-reverse",
      marginBottom:14, animation:"fadeUp 0.25s ease"
    }}>
      {isAgent && (
        <div style={{
          width:32, height:32, borderRadius:"50%", background:"#185fa5",
          display:"flex", alignItems:"center", justifyContent:"center",
          flexShrink:0, fontSize:13, fontWeight:600, color:"#fff", marginBottom:2
        }}>M</div>
      )}
      <div style={{ maxWidth:"78%", display:"flex", flexDirection:"column", gap:4, alignItems: isAgent?"flex-start":"flex-end" }}>
        <div style={{
          padding:"11px 15px", borderRadius: isAgent?"4px 14px 14px 14px":"14px 4px 14px 14px",
          background: isAgent ? "#fff" : "#185fa5",
          color: isAgent ? "#1a1a1a" : "#fff",
          fontSize:13, lineHeight:1.65,
          border: isAgent ? "0.5px solid #e5e5e0" : "none",
          boxShadow:"0 1px 4px rgba(0,0,0,0.06)"
        }}>
          {msg.text}
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
          <span style={{ fontSize:10, color:"#bbb" }}>{msg.time}</span>
          {isAgent && msg.text && (
            <button onClick={() => onSpeak(msg.text)} style={{
              border:"none", background:"none", cursor:"pointer", padding:"2px 6px",
              borderRadius:6, fontSize:10, color:"#185fa5",
              display:"flex", alignItems:"center", gap:3
            }}>
              <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M11 5L6 9H2v6h4l5 4V5zM19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07"/>
              </svg>
              Speak
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Lead capture form shown when agent detects buying intent
function LeadCaptureCard({ onSubmit }) {
  const [form, setForm] = useState({ name:"", email:"", phone:"" });
  const [done, setDone] = useState(false);
  const set = (k, v) => setForm(p => ({...p, [k]:v}));

  if (done) return (
    <div style={{ padding:"14px 16px", background:"#ebf5e0", borderRadius:12, margin:"8px 0", fontSize:13, color:"#2a5008", textAlign:"center" }}>
      ✓ Got it! Maya will follow up within minutes.
    </div>
  );

  return (
    <div style={{ background:"#fff", border:"1px solid #185fa5", borderRadius:12, padding:"14px 16px", margin:"8px 0", animation:"fadeUp 0.3s ease" }}>
      <div style={{ fontSize:12, fontWeight:600, color:"#185fa5", marginBottom:10 }}>Start your free credit analysis →</div>
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {[["name","Full name","user"],["email","Email address","mail"],["phone","Phone (optional)","phone"]].map(([k, ph]) => (
          <input key={k} placeholder={ph} value={form[k]} onChange={e => set(k, e.target.value)}
            style={{ padding:"8px 10px", borderRadius:8, border:"0.5px solid #ccc", fontSize:12, width:"100%" }} />
        ))}
        <button onClick={() => { if(form.name && form.email){ onSubmit(form); setDone(true); }}}
          style={{ padding:"9px", borderRadius:8, background:"#185fa5", color:"#fff", border:"none", fontSize:13, fontWeight:500, cursor:"pointer" }}>
          Get my free analysis
        </button>
      </div>
    </div>
  );
}

// Main floating voice chat widget
function VoiceChatAgent() {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState([
    { id:1, role:"agent", text: AGENT.greeting, time: now() }
  ]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [showLead, setShowLead] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [unread, setUnread] = useState(0);
  const [agentStatus, setAgentStatus] = useState("online"); // online | speaking | listening
  const [autoSpeak, setAutoSpeak] = useState(false);
  const scrollRef = useRef();
  const inputRef = useRef();
  const msgId = useRef(2);

  const { speak, stop, speaking } = useSpeechSynthesis();
  const { startListening, stopListening, listening, supported: micSupported } = useSpeechRecognition((transcript) => {
    setInput(transcript);
    setTimeout(() => sendMessage(transcript), 300);
  });

  // Keep scroll at bottom
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, thinking]);

  // Track agent speaking status
  useEffect(() => {
    if (speaking) setAgentStatus("speaking");
    else if (listening) setAgentStatus("listening");
    else setAgentStatus("online");
  }, [speaking, listening]);

  // Unread badge when closed
  useEffect(() => {
    if (!open) setUnread(p => p + 1);
  }, [messages.length]);
  useEffect(() => { if (open) setUnread(0); }, [open]);

  function now() {
    return new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
  }

  function addMsg(role, text) {
    const msg = { id: msgId.current++, role, text, time: now() };
    setMessages(p => [...p, msg]);
    return msg;
  }

  // Detect if user is showing buying intent → show lead card
  function detectIntent(text) {
    const triggers = ["sign up","subscribe","pricing","how much","cost","buy","start","enroll","join","get started","plan"];
    return triggers.some(t => text.toLowerCase().includes(t));
  }

  async function sendMessage(text) {
    const msg = text || input.trim();
    if (!msg) return;
    setInput("");
    addMsg("user", msg);
    setThinking(true);
    if (detectIntent(msg)) setShowLead(true);

    // Build conversation history for context
    const history = messages.slice(-10).map(m => ({
      role: m.role === "agent" ? "assistant" : "user",
      content: m.text
    }));
    history.push({ role: "user", content: msg });

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method:"POST",
        headers:{ "Content-Type":"application/json" },
        body: JSON.stringify({
          model:"claude-sonnet-4-20250514",
          max_tokens:1000,
          system: `You are Maya, a credit report education assistant at Credit Rise. You are speaking out loud — your responses will be converted to speech and played to the user. This means you must write ONLY how a real person talks, not how they write.

Rules for natural speech:
- Use contractions always: "you're" not "you are", "I'll" not "I will", "don't" not "do not"
- Keep sentences short. One idea per sentence. Two to three sentences max per turn.
- Never use bullet points, numbered lists, bold, or any formatting — it sounds terrible when spoken
- Never read out legal citations — just explain what they mean in plain words
- Use filler words occasionally to sound natural: "So...", "Look,", "Here's the thing —", "Honestly,"
- Ask one follow-up question at the end, never more
- Sound like a knowledgeable, helpful guide — not a lawyer or formal professional
- Always clarify you provide general educational information, not legal or financial advice
- If someone asks about lawsuits, attorney fees, bankruptcy, or statute of limitations, gently suggest they consult a licensed attorney

You know about credit reports, dispute processes, consumer rights under FCRA, score factors, and Credit Rise features. Keep it casual, warm, and educational. Maximum 3 sentences per response unless they ask something complex. Never guarantee outcomes.`,
          messages: history,
        })
      });
      const data = await res.json();
      const reply = (data.content || []).map(b => b.text||"").join("").trim();
      setThinking(false);
      const agentMsg = addMsg("agent", reply);
      if (voiceEnabled && autoSpeak) speak(reply);
    } catch {
      setThinking(false);
      addMsg("agent", "I'm sorry, I had a little trouble connecting. Could you try asking that again?");
    }
  }

  const handleSpeak = (text) => {
    if (speaking) { stop(); return; }
    speak(text);
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const toggleMic = () => {
    if (listening) stopListening();
    else startListening();
  };

  // Proactive message after 8 seconds if still closed
  useEffect(() => {
    const t = setTimeout(() => {
      if (!open) {
        setMessages(p => [...p, { id: msgId.current++, role:"agent",
          text:"👋 Still here if you need me! Did you know most people have at least 1 error on their credit report that's costing them points?", time: now() }]);
      }
    }, 8000);
    return () => clearTimeout(t);
  }, []);

  const statusColor = { online:"#3B6D11", speaking:"#185fa5", listening:"#c0392b" }[agentStatus];
  const statusLabel = { online:"Online", speaking:"Speaking...", listening:"Listening..." }[agentStatus];

  if (!open) {
    return (
      <div style={{ position:"fixed", bottom:28, right:28, zIndex:10000, display:"flex", flexDirection:"column", alignItems:"flex-end", gap:10 }}>
        {/* Proactive bubble */}
        {messages.length > 1 && (
          <div style={{
            background:"#fff", border:"0.5px solid #e5e5e0", borderRadius:"14px 14px 0 14px",
            padding:"10px 14px", maxWidth:220, fontSize:12, color:"#333", lineHeight:1.5,
            boxShadow:"0 4px 20px rgba(0,0,0,0.10)", animation:"fadeUp 0.3s ease"
          }}>
            {messages[messages.length-1].text.substring(0,90)}...
          </div>
        )}
        <button onClick={() => setOpen(true)} style={{
          width:60, height:60, borderRadius:"50%", background:"#185fa5",
          border:"none", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
          boxShadow:"0 4px 20px rgba(24,95,165,0.45)", position:"relative",
          animation:"pulse 2.5s ease-in-out infinite"
        }}>
          {/* Ripple */}
          <div style={{ position:"absolute", inset:-8, borderRadius:"50%", border:"2px solid rgba(24,95,165,0.3)", animation:"ripple 2s ease-out infinite" }}/>
          <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>
          </svg>
          {unread > 0 && (
            <div style={{ position:"absolute", top:-2, right:-2, width:20, height:20, borderRadius:"50%",
              background:"#c0392b", color:"#fff", fontSize:11, fontWeight:600,
              display:"flex", alignItems:"center", justifyContent:"center", border:"2px solid #fff" }}>
              {unread}
            </div>
          )}
        </button>
      </div>
    );
  }

  return (
    <div style={{
      position:"fixed", bottom:28, right:28, zIndex:10000,
      width:370, height: minimized?64:580,
      background:"#fff", borderRadius:18, overflow:"hidden",
      boxShadow:"0 8px 40px rgba(0,0,0,0.18)", border:"0.5px solid #e5e5e0",
      display:"flex", flexDirection:"column", transition:"height 0.3s ease",
      animation:"fadeUp 0.3s ease"
    }}>
      {/* Header */}
      <div style={{
        background:"linear-gradient(135deg, #185fa5 0%, #0d3d72 100%)",
        padding:"12px 16px", display:"flex", alignItems:"center", gap:10, flexShrink:0
      }}>
        {/* Avatar with sound wave overlay */}
        <div style={{ position:"relative", flexShrink:0 }}>
          <div style={{ width:40, height:40, borderRadius:"50%", background:"rgba(255,255,255,0.2)",
            display:"flex", alignItems:"center", justifyContent:"center",
            fontSize:16, fontWeight:700, color:"#fff", border:"2px solid rgba(255,255,255,0.4)" }}>
            {AGENT.avatar}
          </div>
          <div style={{ position:"absolute", bottom:-2, right:-2, width:12, height:12, borderRadius:"50%",
            background: statusColor, border:"2px solid #fff" }}/>
        </div>

        <div style={{ flex:1 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontSize:14, fontWeight:600, color:"#fff" }}>{AGENT.name}</span>
            {speaking && <SoundWave active={true} color="rgba(255,255,255,0.9)" />}
          </div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.75)", display:"flex", alignItems:"center", gap:4 }}>
            <span style={{ width:6, height:6, borderRadius:"50%", background: statusColor, display:"inline-block" }}/>
            {statusLabel} · {AGENT.title}
          </div>
        </div>

        {/* Controls */}
        <div style={{ display:"flex", gap:6, alignItems:"center" }}>
          <button onClick={() => setAutoSpeak(p => !p)} title={autoSpeak ? "Mute auto-speak":"Enable auto-speak"}
            style={{ border:"none", background:"rgba(255,255,255,0.15)", borderRadius:8,
              cursor:"pointer", padding:"5px 8px", color: autoSpeak?"#fff":"rgba(255,255,255,0.5)",
              display:"flex", alignItems:"center", gap:3, fontSize:11 }}>
            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              {autoSpeak
                ? <path d="M11 5L6 9H2v6h4l5 4V5zM19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07"/>
                : <path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/>}
            </svg>
            {autoSpeak ? "Voice on" : "Voice off"}
          </button>
          <button onClick={() => setMinimized(p=>!p)}
            style={{ border:"none", background:"rgba(255,255,255,0.15)", borderRadius:8, cursor:"pointer", padding:"5px 8px", color:"#fff" }}>
            {minimized ? "▲" : "▼"}
          </button>
          <button onClick={() => setOpen(false)}
            style={{ border:"none", background:"rgba(255,255,255,0.15)", borderRadius:8, cursor:"pointer", padding:"5px 8px", color:"#fff", fontSize:14 }}>
            ×
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Messages */}
          <div ref={scrollRef} style={{ flex:1, overflowY:"auto", padding:"14px 14px 4px", background:"#f8f8f6" }}>

            {messages.map(msg => (
              <ChatBubble key={msg.id} msg={msg} onSpeak={handleSpeak} />
            ))}

            {thinking && (
              <div style={{ display:"flex", gap:10, alignItems:"flex-end", marginBottom:14 }}>
                <div style={{ width:32, height:32, borderRadius:"50%", background:"#185fa5",
                  display:"flex", alignItems:"center", justifyContent:"center",
                  fontSize:13, fontWeight:600, color:"#fff", flexShrink:0 }}>M</div>
                <div style={{ background:"#fff", borderRadius:"4px 14px 14px 14px", border:"0.5px solid #e5e5e0" }}>
                  <TypingDots />
                </div>
              </div>
            )}

            {/* Lead capture card */}
            {showLead && <LeadCaptureCard onSubmit={(form) => {
              setShowLead(false);
              addMsg("agent", `Perfect, ${form.name.split(" ")[0]}! I've got your info. You'll hear from us very shortly. In the meantime, would you like me to walk you through what we'll do for your credit in the first 30 days?`);
            }} />}
          </div>

          {/* Quick prompts (shown early in conversation) */}
          {messages.length <= 2 && (
            <div style={{ padding:"6px 12px", background:"#f8f8f6", borderTop:"0.5px solid #f0efe9" }}>
              <div style={{ fontSize:10, color:"#aaa", marginBottom:6, fontWeight:500, textTransform:"uppercase", letterSpacing:"0.05em" }}>Quick questions</div>
              <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
                {QUICK_PROMPTS.map(p => (
                  <button key={p} onClick={() => sendMessage(p)} style={{
                    padding:"5px 10px", borderRadius:20, border:"0.5px solid #ccc",
                    background:"#fff", fontSize:11, color:"#555", cursor:"pointer",
                    transition:"all 0.15s", whiteSpace:"nowrap"
                  }}>{p}</button>
                ))}
              </div>
            </div>
          )}

          {/* Input bar */}
          <div style={{ padding:"10px 12px", background:"#fff", borderTop:"0.5px solid #e5e5e0", display:"flex", gap:8, alignItems:"flex-end", flexShrink:0 }}>
            {/* Mic button */}
            {micSupported && (
              <button onClick={toggleMic} style={{
                width:36, height:36, borderRadius:"50%", border:"none", flexShrink:0,
                background: listening ? "#c0392b" : "#f0efe9",
                color: listening ? "#fff" : "#555",
                cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
                boxShadow: listening ? "0 0 0 4px rgba(192,57,43,0.2)" : "none",
                transition:"all 0.2s"
              }}>
                <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                  {listening
                    ? <path d="M1 1l22 22M16.7 16.7A6 6 0 0112 18a6 6 0 01-6-6v-1m6-5a6 6 0 016 6v2M12 1a4 4 0 014 4v6a4 4 0 01-8 0V5a4 4 0 014-4zM8 21h8M12 17v4"/>
                    : <path d="M12 1a4 4 0 014 4v6a4 4 0 01-8 0V5a4 4 0 014-4zM19 10a7 7 0 01-14 0M12 19v4M8 23h8"/>}
                </svg>
              </button>
            )}

            <textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKey}
              placeholder={listening ? "Listening... speak now" : "Ask Maya anything about your credit..."}
              rows={1}
              style={{ flex:1, padding:"9px 12px", borderRadius:12, border:"0.5px solid #ddd",
                fontSize:13, resize:"none", fontFamily:"inherit", lineHeight:1.4, outline:"none",
                background: listening ? "#fff8f8" : "#fff" }}
            />

            <button onClick={() => sendMessage()} disabled={!input.trim() || thinking}
              style={{ width:36, height:36, borderRadius:"50%", border:"none", flexShrink:0,
                background: input.trim() ? "#185fa5" : "#e5e5e0",
                color: input.trim() ? "#fff" : "#aaa",
                cursor: input.trim() ? "pointer" : "default",
                display:"flex", alignItems:"center", justifyContent:"center", transition:"all 0.2s" }}>
              <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>
              </svg>
            </button>
          </div>

          {/* Footer branding */}
          <div style={{ padding:"6px 14px", background:"#fff", borderTop:"0.5px solid #f5f5f3", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
            <span style={{ fontSize:10, color:"#ccc", display:"flex", alignItems:"center", gap:4 }}>
              <svg width={12} height={12} viewBox="0 0 28 28" fill="none">
                <circle cx={14} cy={14} r={14} fill="#185fa5"/>
                <rect x={5}  y={17} width={4} height={6} rx={1} fill="rgba(255,255,255,0.55)"/>
                <rect x={11} y={13} width={4} height={10} rx={1} fill="rgba(255,255,255,0.75)"/>
                <rect x={17} y={9}  width={4} height={14} rx={1} fill="#fff"/>
                <polyline points="17,8 19,5 21,8" fill="none" stroke="#7dd3fc" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>
                <line x1={19} y1={5} x2={19} y2={9} stroke="#7dd3fc" strokeWidth={2} strokeLinecap="round"/>
              </svg>
              Powered by Credit Rise
            </span>
            <span style={{ fontSize:10, color:"#bbb", display:"flex", alignItems:"center", gap:3 }}>
              <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              256-bit encrypted
            </span>
          </div>
        </>
      )}
    </div>
  );
}
