import React, { useState, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { initials } from "../../utils/formatters";
import logo from "../../assets/logo.jpg";

const OWNER_NAV = [
  { label: "Dashboard", icon: "📊", view: "owner-dashboard" },
  { label: "Branches", icon: "🏪", view: "branches" },
  { label: "Users", icon: "👥", view: "users" },
  { label: "Stock Overview", icon: "📦", view: "owner-stock" },
  { label: "Reports", icon: "📈", view: "owner-reports" },
  { label: "Discounts", icon: "🏷️", view: "discounts" },
  { label: "Products", icon: "👗", view: "categories" },
];

const MANAGER_NAV = [
  { label: "Dashboard", icon: "📊", view: "manager-dashboard" },
  { label: "Stock Manager", icon: "📦", view: "stock-manager" },
  { label: "Receive Stock", icon: "📥", view: "receive-stock" },
  { label: "Transfer Stock", icon: "🔄", view: "transfer-stock" },
  { label: "Reports", icon: "📈", view: "manager-reports" },
  { label: "Product Search", icon: "🔍", view: "product-search" },
  { label: "Print Labels", icon: "🏷️", view: "label-printer" },
  { label: "Products", icon: "👗", view: "categories" },
];

const CASHIER_NAV = [
  { label: "POS / Checkout",  icon: "🛒", view: "pos" },
  { label: "Returns",         icon: "↩️", view: "cashier-returns" },
  { label: "Sales History",   icon: "🧾", view: "cashier-history" },
  { label: "Product Search",  icon: "🔍", view: "cashier-search" },
  { label: "Products",        icon: "👗", view: "cashier-products" },
];

const NAV_MAP = {
  Owner: OWNER_NAV,
  Admin: OWNER_NAV, // legacy DB role name — same access as Owner
  Manager: MANAGER_NAV,
  Cashier: CASHIER_NAV,
};

const IS_WEB = process.env.IS_WEB === 'true';

const Sidebar = ({ currentView, setView, onClose }) => {
  const { user, logout } = useAuth();
  // null = not available (web build) or still loading
  const [autoStart, setAutoStart] = useState(null);
  useEffect(() => {
    window.electronAPI?.getAutoStart?.().then(setAutoStart).catch(() => {});
  }, []);
  const [customerDisplay, setCustomerDisplay] = useState(null); // { enabled, hasSecondScreen }
  useEffect(() => {
    if (user?.role !== "Cashier") return;
    window.electronAPI?.getCustomerDisplay?.().then(setCustomerDisplay).catch(() => {});
  }, [user?.role]);
  const toggleCustomerDisplay = async () => {
    const enabled = await window.electronAPI.setCustomerDisplay(!customerDisplay.enabled);
    setCustomerDisplay((c) => ({ ...c, enabled }));
  };
  const toggleAutoStart = async () => {
    const next = await window.electronAPI.setAutoStart(!autoStart);
    setAutoStart(next);
  };
  if (!user) return null;

  let navItems = NAV_MAP[user.role] || CASHIER_NAV;
  // Label printing requires a physical desktop printer — hide it on web
  if (IS_WEB) navItems = navItems.filter(item => item.view !== 'label-printer');

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <img
            src={logo}
            alt="Teen Girl"
            style={{
              width: 38,
              height: 38,
              objectFit: "contain",
              borderRadius: "50%",
              flexShrink: 0,
            }}
          />
          <div>
            <div className="sidebar-brand-name">Teen Girl</div>
            <div className="sidebar-brand-sub">POS System</div>
          </div>
          {/* Close button — web/mobile only */}
          {onClose && (
            <button
              onClick={onClose}
              style={{
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 6,
                color: "rgba(255,255,255,0.6)",
                fontSize: 16,
                lineHeight: 1,
                padding: "4px 9px",
                cursor: "pointer",
                flexShrink: 0,
                marginLeft: "auto",
              }}
              title="Close menu"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {user.branchName && user.role !== "Owner" && user.role !== "Admin" && (
        <div className="sidebar-branch-tag">📍 {user.branchName}</div>
      )}

      <nav className="sidebar-nav">
        {navItems.map((item) => (
          <div
            key={item.view}
            className={`nav-item ${currentView === item.view ? "active" : ""}`}
            onClick={() => setView(item.view)}
          >
            <span className="nav-icon">{item.icon}</span>
            {item.label}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-user">
          <div className="sidebar-avatar">
            {initials(user.fullName || user.username)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Full name — shown only if it exists and is different from username */}
            {user.fullName && user.fullName !== user.username && (
              <div
                className="sidebar-user-name"
                style={{ fontWeight: 700, fontSize: 13 }}
                title={user.fullName}
              >
                {user.fullName}
              </div>
            )}
            {/* Username row */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                marginTop: user.fullName ? 1 : 0,
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  color: "var(--text-muted)",
                  fontWeight: 600,
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                  flexShrink: 0,
                }}
              >
                User
              </span>
              <span
                className="sidebar-user-name"
                style={{
                  fontWeight: user.fullName ? 500 : 700,
                  fontSize: user.fullName ? 11 : 13,
                  opacity: user.fullName ? 0.75 : 1,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={user.username}
              >
                {user.username}
              </span>
            </div>
            {/* Role row */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                marginTop: 2,
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  color: "var(--text-muted)",
                  fontWeight: 600,
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                  flexShrink: 0,
                }}
              >
                Role
              </span>
              <div className="sidebar-user-role" style={{ margin: 0 }}>
                {user.role}
              </div>
            </div>
          </div>
        </div>
        <button className="sidebar-logout-btn" onClick={logout}>
          ⬅ Sign Out
        </button>

        {customerDisplay && (
          <label
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-muted)', padding: '8px 12px 0', cursor: 'pointer' }}
            title={customerDisplay.hasSecondScreen ? 'Show the cart and total on the customer-facing screen' : 'No second screen detected — it will open when one is connected'}
          >
            <input type="checkbox" checked={customerDisplay.enabled} onChange={toggleCustomerDisplay} />
            Customer display
          </label>
        )}

        {autoStart !== null && (
          <label
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-muted)', padding: '8px 12px 0', cursor: 'pointer' }}
            title="Open this app automatically when Windows starts"
          >
            <input type="checkbox" checked={autoStart} onChange={toggleAutoStart} />
            Start with Windows
          </label>
        )}

        {/* Developer credit */}
        <div style={{
          textAlign: 'center', padding: '10px 12px 4px',
          borderTop: '1px solid var(--border)', marginTop: 8,
        }}>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 2 }}>Developed by</div>
          <a
            href="https://www.linkedin.com/in/disura-sandaruwan-649a422b8"
            target="_blank"
            rel="noreferrer"
            onClick={(e) => { e.preventDefault(); window.open('https://www.linkedin.com/in/disura-sandaruwan-649a422b8'); }}
            style={{
              fontSize: 11, fontWeight: 600, color: 'var(--pink)',
              textDecoration: 'none', cursor: 'pointer',
            }}
          >
            M. P. P. Disura Sandaruwan
          </a>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
