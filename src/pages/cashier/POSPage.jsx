import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { scanProductByBarcode, searchProducts } from '../../services/productService';
import { processCheckout } from '../../services/saleService';
import { getActiveDiscounts } from '../../services/discountService';
import { getSaleDetail } from '../../services/saleService';
import { printReceipt } from '../../utils/printUtils';
import { fmtCurrency, calcDiscount } from '../../utils/formatters';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { cacheCatalog, queueOfflineSale, syncOfflineQueue, isNetworkError, searchCachedCatalog, findInCachedCatalog, getPendingSyncCount, nextOfflineReceiptNo, reduceCachedStock, getFailedSales, retryFailedSale, discardQueuedSale } from '../../services/offlineService';
import { holdSale, getHeldSales, resumeSale, deleteHeldSale } from '../../services/heldSaleService';

const POSPage = () => {
  const { user } = useAuth();
  const scanRef = useRef(null);
  const [barcode, setBarcode] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [cart, setCart] = useState([]);
  const [discounts, setDiscounts] = useState([]);
  const [selectedDiscount, setSelectedDiscount] = useState(null);
  const [adhocDiscount, setAdhocDiscount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [amountTendered, setAmountTendered] = useState('');
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [heldSales, setHeldSales] = useState([]);
  const [showHeldPanel, setShowHeldPanel] = useState(false);
  const [showCardModal, setShowCardModal] = useState(false);
  const [pendingCardPayload, setPendingCardPayload] = useState(null);
  const [failedSales, setFailedSales] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const searchTimer = useRef(null);
  const searchSeq = useRef(0);
  const [showFailedPanel, setShowFailedPanel] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    getHeldSales().then(setHeldSales).catch(() => {});
  }, []);

  const branchId = user?.branchId;

  useEffect(() => {
    if (branchId) scanRef.current?.focus();
  }, [branchId]);

  const isOnline = useOnlineStatus();

  // Load preset discounts; keep a copy on this computer so they still work offline
  useEffect(() => {
    if (!branchId) return;
    getActiveDiscounts()
      .then((list) => {
        setDiscounts(list);
        try { localStorage.setItem('tg_discounts_cache', JSON.stringify(list)); } catch { /* ignore */ }
      })
      .catch(() => {
        try {
          const cached = JSON.parse(localStorage.getItem('tg_discounts_cache') || '[]');
          setDiscounts(Array.isArray(cached) ? cached : []);
        } catch { setDiscounts([]); }
      });
  }, [branchId, isOnline]);

  // If the login session expires mid-sale the app reloads to the login page.
  // Keep the cart so it can be restored after logging in again.
  const cartRef = useRef(cart);
  useEffect(() => { cartRef.current = cart; }, [cart]);
  useEffect(() => {
    const onExpired = () => {
      if (cartRef.current.length) {
        try { localStorage.setItem('tg_cart_draft', JSON.stringify({ userId: user?.id, cart: cartRef.current })); } catch { /* ignore */ }
      }
    };
    window.addEventListener('tg-session-expired', onExpired);
    return () => window.removeEventListener('tg-session-expired', onExpired);
  }, [user?.id]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem('tg_cart_draft');
      if (!raw) return;
      localStorage.removeItem('tg_cart_draft');
      const draft = JSON.parse(raw);
      if (draft.userId === user?.id && Array.isArray(draft.cart) && draft.cart.length > 0) {
        setCart(draft.cart);
        showMsg('success', 'Your previous cart was restored after signing in again.');
      }
    } catch { /* ignore a bad draft */ }
  }, []);

  // Refresh the local catalog cache every 5 minutes while online
  useEffect(() => {
    if (!branchId || !isOnline) return;
    cacheCatalog(branchId);
    const t = setInterval(() => cacheCatalog(branchId), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [branchId, isOnline]);

  // Try to push any queued offline sales every 20 seconds once back online
  const refreshQueueStatus = useCallback(() => {
    getFailedSales().then(setFailedSales).catch(() => {});
    getPendingSyncCount().then(setPendingCount).catch(() => {});
  }, []);

  useEffect(() => { refreshQueueStatus(); }, [refreshQueueStatus]);

  useEffect(() => {
    if (!isOnline) return;
    const t = setInterval(async () => {
      await syncOfflineQueue(({ success, error }) => {
        if (success) showMsg('success', '✅ An offline sale was synced successfully.');
        else showMsg('error', `⚠️ An offline sale failed to sync: ${error}`);
      });
      refreshQueueStatus();
    }, 20000);
    return () => clearInterval(t);
  }, [isOnline, refreshQueueStatus]);

  const showMsg = (type, msg) => {
    if (type === 'success') { setSuccessMsg(msg); setTimeout(() => setSuccessMsg(''), 3000); }
    else { setErrorMsg(msg); setTimeout(() => setErrorMsg(''), 4000); }
  };

  const addToCart = useCallback((product) => {
    if (product.stock_qty <= 0) { showMsg('error', `${product.name} is out of stock!`); return; }
    setCart(prev => {
      const existing = prev.find(i => i.sku === product.sku);
      if (existing) {
        if (existing.quantity >= product.stock_qty) { showMsg('error', 'Insufficient stock!'); return prev; }
        return prev.map(i => i.sku === product.sku ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...product, quantity: 1, price: parseFloat(product.price || product.base_price) }];
    });
    clearTimeout(searchTimer.current);
    searchSeq.current += 1;
    setSearchQ('');
    setSearchResults([]);
    scanRef.current?.focus();
  }, []);

  useEffect(() => () => clearTimeout(searchTimer.current), []);

  const handleScan = async (e) => {
    if (e.key !== 'Enter' || !barcode.trim()) return;
    const code = barcode.trim();
    // A scan finishes with Enter — don't let the typing-search fire for the scanned code
    clearTimeout(searchTimer.current);
    searchSeq.current += 1;
    try {
      const product = await scanProductByBarcode(code, branchId);
      addToCart(product);
    } catch (err) {
      if (isNetworkError(err)) {
        const found = await findInCachedCatalog(code);
        if (found) { addToCart(found); setBarcode(''); return; }
        showMsg('error', `Offline — "${code}" not found in cached catalog`);
      } else {
        showMsg('error', `QR code "${code}" not found!`);
      }
    }
    setBarcode('');
  };

  const runSearch = async (q) => {
    const seq = ++searchSeq.current; // lets us ignore a slow, outdated response
    setSearchQ(q);
    if (q.length < 2) { setSearchResults([]); return; }
    try {
      const results = await searchProducts(q, branchId);
      if (seq !== searchSeq.current) return;
      // Only show variants that are active for this branch
      setSearchResults((results || []).filter(r => r.is_active_here === true));
    } catch (err) {
      if (seq !== searchSeq.current) return;
      if (isNetworkError(err)) {
        // Offline — search the catalog saved on this computer
        const cached = await searchCachedCatalog(q);
        if (seq !== searchSeq.current) return;
        setSearchResults(cached);
        if (cached.length === 0) showMsg('error', 'Offline — no matching item in the saved catalog');
      } else if (err.response?.status !== 400) {
        showMsg('error', 'Search failed — check connection');
      }
    }
  };

  const updateQty = (sku, delta) => {
    setCart(prev => prev.map(i => {
      if (i.sku !== sku) return i;
      const newQty = i.quantity + delta;
      if (newQty <= 0) return null;
      if (delta > 0 && i.stock_qty != null && newQty > i.stock_qty) {
        showMsg('error', `Only ${i.stock_qty} in stock for ${i.name}`);
        return i;
      }
      return { ...i, quantity: newQty };
    }).filter(Boolean));
  };

  const removeItem = (sku) => setCart(prev => prev.filter(i => i.sku !== sku));

  const subtotal = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const discountAmt = selectedDiscount
    ? calcDiscount(subtotal, selectedDiscount)
    : (Number.isFinite(parseFloat(adhocDiscount)) && parseFloat(adhocDiscount) > 0 ? Math.min(parseFloat(adhocDiscount), subtotal) : 0);
  const total = Math.max(0, subtotal - discountAmt);
  const change = Math.max(0, parseFloat(amountTendered || 0) - total);

  useEffect(() => {
    window.electronAPI?.sendCartUpdate({ cart, subtotal, discountAmt, total });
    // Clear the customer-facing display the moment this page is left —
    // covers navigating to another section, logging out, or closing the app.
    return () => {
      window.electronAPI?.sendCartUpdate({ cart: [], subtotal: 0, discountAmt: 0, total: 0 });
    };
  }, [cart, subtotal, discountAmt, total]);

  const buildPayload = () => ({
    cart: cart.map(i => ({ sku: i.sku, quantity: i.quantity, variant_price: i.price, base_price: i.price })),
    subtotal, discountId: selectedDiscount?.id || null,
    adhocDiscountAmount: !selectedDiscount && Number.isFinite(parseFloat(adhocDiscount)) && parseFloat(adhocDiscount) > 0 ? parseFloat(adhocDiscount) : null,
    discountAmount: discountAmt, total, paymentMethod,
    amountTendered: parseFloat(amountTendered || total), branchId,
    clientRef: crypto.randomUUID(),
  });

  const handleCheckout = async () => {
    if (cart.length === 0) { showMsg('error', 'Cart is empty!'); return; }
    if (paymentMethod === 'cash' && parseFloat(amountTendered || 0) < total) {
      showMsg('error', 'Amount tendered is less than total!'); return;
    }
    // Card: show confirmation modal first — cashier must process card on terminal
    if (paymentMethod === 'card') {
      setPendingCardPayload(buildPayload());
      setShowCardModal(true);
      return;
    }
    await submitCheckout(buildPayload());
  };

  const submitCheckout = async (payload) => {
    if (submittingRef.current) return; // ignore a second click while a sale is being saved
    submittingRef.current = true;
    try {
      await runCheckout(payload);
    } finally {
      submittingRef.current = false;
    }
  };

  const runCheckout = async (payload) => {
    setLoading(true);
    const attemptedAt = new Date().toISOString();
    let res;
    try {
      res = await processCheckout(payload);
    } catch (err) {
      await handleCheckoutFailure(err, payload, attemptedAt);
      setLoading(false);
      scanRef.current?.focus();
      return;
    }

    // From here the sale IS saved on the server — never queue it again, whatever happens next.
    const clearCart = () => {
      setCart([]);
      setSelectedDiscount(null);
      setAdhocDiscount('');
      setAmountTendered('');
    };
    try {
      window.electronAPI?.showNotification('Sale Complete', `Sale #${res.saleId} · ${fmtCurrency(total)}`);

      // Open cash drawer before printing receipt (cash sales only)
      if (payload.paymentMethod === 'cash') {
        window.electronAPI?.openCashDrawer?.();
      }

      const saleDetail = await getSaleDetail(res.saleId);
      await printReceipt({
        sale: saleDetail,
        items: saleDetail.items,
        branchName: user.branchName,
        cashierName: user.fullName || user.username,
      });

      showMsg('success', `✅ Payment successful! Receipt: ${res.receiptNumber || '#'+res.saleId} · Change: ${fmtCurrency(change)}`);
    } catch {
      showMsg('success', `✅ Sale saved (${res.receiptNumber || '#'+res.saleId}), but the receipt could not be printed. Reprint it from Sales History.`);
    } finally {
      clearCart();
      setLoading(false);
      scanRef.current?.focus();
    }
  };

  const handleCheckoutFailure = async (err, payload, attemptedAt) => {
    if (!isNetworkError(err)) {
      showMsg('error', err.response?.data?.error || 'Checkout failed!');
      return;
    }
    // No connection — queue the sale locally instead of losing it.
    // saleDate keeps the real sale time; clientRef stops a double-save if the server did get it.
    try {
      await queueOfflineSale({ ...payload, saleDate: attemptedAt });
      refreshQueueStatus();
    } catch {
      showMsg('error', 'Could not save the sale. Please try again.');
      return;
    }

    const soldItems = cart;
    reduceCachedStock(soldItems).catch(() => {});
    setCart([]);
    setSelectedDiscount(null);
    setAdhocDiscount('');
    setAmountTendered('');

    try {
      if (payload.paymentMethod === 'cash') {
        window.electronAPI?.openCashDrawer?.();
      }
      const offlineReceiptNo = nextOfflineReceiptNo();
      await printReceipt({
        sale: {
          receipt_number: offlineReceiptNo,
          sale_date: new Date(attemptedAt),
          subtotal: payload.subtotal, discount_amount: payload.discountAmount,
          total_amount: payload.total, amount_tendered: payload.amountTendered,
          change_amount: payload.amountTendered - payload.total,
        },
        items: soldItems.map(i => ({ product_name: i.name, sku: i.sku, size: i.size, color: i.color, quantity: i.quantity, unit_price: i.price, total_price: i.price * i.quantity, stated_price: i.stated_price || null })),
        branchName: user.branchName,
        cashierName: user.fullName || user.username,
      });
      showMsg('success', `⚠️ Offline — sale saved as ${offlineReceiptNo}, will sync automatically once reconnected.`);
    } catch {
      showMsg('success', '⚠️ Offline — sale saved and will sync automatically, but the receipt could not be printed.');
    }
  };

  const handleHoldSale = async () => {
    if (cart.length === 0) { showMsg('error', 'Cart is empty!'); return; }
    try {
      await holdSale({ cart, discountId: selectedDiscount?.id || null, customerNote: '' });
      setCart([]);
      setSelectedDiscount(null);
      setAdhocDiscount('');
      setAmountTendered('');
      showMsg('success', '⏸ Sale held. Start a new bill anytime.');
      getHeldSales().then(setHeldSales).catch(() => {});
    } catch (err) {
      showMsg('error', isNetworkError(err)
        ? 'Holding a sale needs an internet connection. Complete the sale offline instead.'
        : err.response?.data?.error || 'Could not hold sale');
    }
  };

  const openHeldPanel = async () => {
    try {
      setHeldSales(await getHeldSales());
      setShowHeldPanel(true);
    } catch (err) {
      showMsg('error', isNetworkError(err)
        ? 'Held sales need an internet connection.'
        : 'Could not load held sales');
    }
  };

  const handleResumeSale = async (id) => {
    try {
      const data = await resumeSale(id);
      setCart(data.cart);
      setSelectedDiscount(discounts.find(d => d.id === data.discountId) || null);
      setShowHeldPanel(false);
      showMsg('success', '▶️ Sale resumed');
      getHeldSales().then(setHeldSales).catch(() => {});
    } catch (err) {
      showMsg('error', err.response?.data?.error || 'Could not resume sale');
    }
  };

  const handleDeleteHeld = async (id) => {
    try {
      await deleteHeldSale(id);
      setHeldSales(prev => prev.filter(h => h.id !== id));
    } catch {
      showMsg('error', 'Could not remove held sale');
    }
  };

  if (!branchId) {
    return (
      <div className="page-content">
        <div className="alert alert-danger">
          ⚠️ Your account has no branch assigned. Please contact the Owner to assign you to a branch before using the POS.
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="pos-wrap">
        {/* LEFT: Products */}
        <div className="pos-left">
          <div className="pos-scan-bar">
            <input
              ref={scanRef}
              className="pos-scan-input"
              placeholder="🔍 Scan QR code or type product name..."
              value={barcode}
              onChange={e => {
                const v = e.target.value;
                setBarcode(v);
                // Wait for a pause in typing/scanning instead of searching on every character
                clearTimeout(searchTimer.current);
                searchSeq.current += 1;
                if (v) searchTimer.current = setTimeout(() => runSearch(v), 300);
              }}
              onKeyDown={handleScan}
            />
            {barcode && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setBarcode(''); setSearchResults([]); }}>✕</button>
            )}
          </div>

          <button
            onClick={openHeldPanel}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              width: 'fit-content',
              margin: '12px 14px 0',
              padding: '10px 16px',
              borderRadius: 10,
              border: '1.5px solid var(--pink)',
              background: 'var(--pink-light)',
              color: 'var(--pink-dark)',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              transition: 'all 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--pink)', e.currentTarget.style.color = '#fff')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--pink-light)', e.currentTarget.style.color = 'var(--pink-dark)')}
          >
            <span style={{ fontSize: 16 }}>📋</span>
            <span>Held Sales</span>
            {heldSales.length > 0 && (
              <span
                style={{
                  background: 'var(--pink)',
                  color: '#fff',
                  borderRadius: 20,
                  minWidth: 20,
                  height: 20,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '0 6px',
                }}
              >
                {heldSales.length}
              </span>
            )}
          </button>

          {(successMsg || errorMsg) && (
            <div style={{ padding: '0 14px' }}>
              {successMsg && <div className="alert alert-success" style={{ marginTop: 10 }}>{successMsg}</div>}
              {errorMsg && <div className="alert alert-danger" style={{ marginTop: 10 }}>{errorMsg}</div>}
            </div>
          )}

          <div className="pos-products">
            {searchResults.length > 0 ? (
              <>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                  {searchResults.length} results for "{searchQ}"
                </p>
                <div className="pos-product-grid">
                  {searchResults.map(p => (
                    <div
                      key={p.sku}
                      className={`pos-product-card ${p.stock_qty <= 0 ? 'out-of-stock' : ''}`}
                      onClick={() => p.stock_qty > 0 && addToCart(p)}
                    >
                      <div className="pos-product-name">{p.name}</div>
                      <div className="pos-product-meta">
                        {p.size && `Size: ${p.size}`} {p.color && `/ ${p.color}`}
                      </div>
                      <div className="pos-product-meta" style={{ marginTop: 2 }}>SKU: {p.sku}</div>
                      <div className="pos-product-price">{fmtCurrency(p.price || p.base_price)}</div>
                      <div style={{ fontSize: 11, marginTop: 4 }}>
                        {p.stock_qty > 0
                          ? <span style={{ color: 'var(--success)' }}>In Stock: {p.stock_qty}</span>
                          : <span style={{ color: 'var(--danger)' }}>Out of Stock</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty-state">
                <span className="empty-state-icon">🔍</span>
                <div className="empty-state-text">Scan a QR code or type a product name to search</div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Cart */}
        <div className="pos-right">
          <div className="pos-cart-header">
            <div className="pos-cart-title">🛒 Current Bill</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {cart.length} item{cart.length !== 1 ? 's' : ''}
            </div>
          </div>

          {!isOnline && (
            <div className="alert alert-danger" style={{ margin: '0 14px 10px' }}>
              🔴 Offline — sales will be saved locally and synced automatically
            </div>
          )}

          {pendingCount > 0 && (
            <div className="alert alert-warning" style={{ margin: '0 14px 10px' }}>
              ⏳ {pendingCount} offline sale{pendingCount > 1 ? 's' : ''} waiting to sync
            </div>
          )}

          {failedSales.length > 0 && (
            <div className="alert alert-danger" style={{ margin: '0 14px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>⚠️ {failedSales.length} offline sale{failedSales.length > 1 ? 's' : ''} could not sync</span>
              <button className="btn btn-sm btn-ghost" onClick={() => setShowFailedPanel(true)}>Review</button>
            </div>
          )}

          {cart.length === 0 ? (
            <div className="empty-state" style={{ flex: 1 }}>
              <span className="empty-state-icon">🛍️</span>
              <div className="empty-state-text">Cart is empty</div>
            </div>
          ) : (
            <div className="pos-cart">
              {cart.map(item => (
                <div className="cart-item" key={item.sku}>
                  <div className="cart-item-info">
                    <div className="cart-item-name">{item.name}</div>
                    <div className="cart-item-sku">
                      {item.sku}
                      {item.size ? ` · ${item.size}` : ''}
                      {item.color ? ` · ${item.color}` : ''}
                    </div>
                  </div>
                  <div className="qty-ctrl">
                    <button className="qty-btn" onClick={() => updateQty(item.sku, -1)}>−</button>
                    <span className="qty-num">{item.quantity}</span>
                    <button className="qty-btn" onClick={() => updateQty(item.sku, 1)}>+</button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                    <div className="cart-item-price">{fmtCurrency(item.price * item.quantity)}</div>
                    <button
                      onClick={() => removeItem(item.sku)}
                      style={{ fontSize: 10, color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer' }}
                    >Remove</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pos-summary">
            {/* Discount selectors — one row */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <div style={{ flex: 1 }}>
                <label className="form-label" style={{ fontSize: 11 }}>Preset Discount</label>
                <select
                  className="form-control"
                  style={{ fontSize: 12 }}
                  value={selectedDiscount?.id || ''}
                  onChange={e => {
                    const disc = discounts.find(d => d.id === parseInt(e.target.value));
                    setSelectedDiscount(disc || null);
                    if (disc) setAdhocDiscount('');
                  }}
                >
                  <option value="">None</option>
                  {discounts.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.type === 'percentage' ? `${d.value}%` : `LKR ${d.value}`})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label className="form-label" style={{ fontSize: 11 }}>Custom Discount (LKR)</label>
                <input
                  className="form-control"
                  style={{ fontSize: 12 }}
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Amount"
                  value={adhocDiscount}
                  onChange={e => {
                    setAdhocDiscount(e.target.value);
                    if (e.target.value) setSelectedDiscount(null);
                  }}
                />
              </div>
            </div>

            <div className="pos-total-row">
              <span>Subtotal</span>
              <span>{fmtCurrency(subtotal)}</span>
            </div>
            {discountAmt > 0 && (
              <div className="pos-total-row discount">
                <span>Discount {selectedDiscount ? `(${selectedDiscount.name})` : '(Custom)'}</span>
                <span>− {fmtCurrency(discountAmt)}</span>
              </div>
            )}
            <div className="pos-total-row grand">
              <span>TOTAL</span>
              <span>{fmtCurrency(total)}</span>
            </div>

            {/* Payment Method */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              {['cash', 'card'].map(m => (
                <button
                  key={m}
                  className={`btn btn-sm ${paymentMethod === m ? 'btn-primary' : 'btn-outline'}`}
                  style={{ flex: 1 }}
                  onClick={() => setPaymentMethod(m)}
                >
                  {m === 'cash' ? '💵 Cash' : '💳 Card'}
                </button>
              ))}
            </div>

            {paymentMethod === 'cash' && (
              <div style={{ marginBottom: 10 }}>
                <label className="form-label">Amount Tendered</label>
                <input
                  className="form-control"
                  type="number"
                  step="0.01"
                  placeholder={`Min: ${total.toFixed(2)}`}
                  value={amountTendered}
                  onChange={e => setAmountTendered(e.target.value)}
                />
                {parseFloat(amountTendered) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 13 }}>
                    <span style={{ color: 'var(--text-sub)' }}>Change</span>
                    <span style={{ fontWeight: 700, color: change >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                      {fmtCurrency(change)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <button
              className="btn btn-primary btn-lg btn-block"
              onClick={handleCheckout}
              disabled={loading || cart.length === 0}
            >
              {loading ? <span className="spinner" /> : '✅ Complete Payment'}
            </button>

            {cart.length > 0 && (
              <>
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button
                    className="btn btn-ghost btn-block"
                    style={{ fontSize: 12, flex: 1 }}
                    onClick={() => { setCart([]); setSelectedDiscount(null); setAdhocDiscount(''); setAmountTendered(''); }}
                  >
                    🗑️ Clear
                  </button>
                  <button
                    className="btn btn-outline btn-block"
                    style={{ fontSize: 12, flex: 1 }}
                    onClick={handleHoldSale}
                  >
                    ⏸ Hold
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {showFailedPanel && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }}>
          <div style={{ background: 'var(--card)', borderRadius: 14, padding: 22, width: 480, maxHeight: '75vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.25)' }}>
            <h3 style={{ margin: '0 0 4px' }}>Offline sales that could not sync</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: 12, margin: '0 0 14px' }}>
              The server rejected these sales. Fix the cause (for example, add stock) and press Retry. Discard only removes the sale from this computer — it will never be recorded.
            </p>
            {failedSales.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Nothing left to review.</div>}
            {failedSales.map((f) => (
              <div key={f.localId} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>{new Date(f.sale.saleDate || f.queuedAt).toLocaleString('en-LK')}</span>
                  <span>{fmtCurrency(f.sale.total)}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0' }}>
                  {f.sale.cart.map((i) => `${i.sku} × ${i.quantity}`).join(', ')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>{f.error}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-sm btn-primary" onClick={async () => { await retryFailedSale(f.localId); refreshQueueStatus(); showMsg('success', 'Queued for retry — it will sync shortly.'); }}>
                    Retry
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={async () => {
                      if (!window.confirm('Discard this sale? It will NOT be recorded in the system and cannot be recovered.')) return;
                      await discardQueuedSale(f.localId);
                      refreshQueueStatus();
                    }}
                  >
                    Discard
                  </button>
                </div>
              </div>
            ))}
            <button className="btn btn-ghost btn-block" style={{ marginTop: 6 }} onClick={() => setShowFailedPanel(false)}>Close</button>
          </div>
        </div>
      )}

      {showCardModal && pendingCardPayload && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }}>
          <div style={{ background: 'var(--card)', borderRadius: 14, padding: 28, width: 360, boxShadow: '0 8px 32px rgba(0,0,0,0.25)' }}>
            <div style={{ textAlign: 'center', marginBottom: 20 }}>
              <div style={{ fontSize: 48, marginBottom: 10 }}>💳</div>
              <h3 style={{ margin: 0, marginBottom: 6 }}>Process Card Payment</h3>
              <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--pink)', margin: '10px 0' }}>
                {fmtCurrency(pendingCardPayload.total)}
              </div>
              <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>
                Enter this amount on the card terminal.<br />
                Ask the customer to tap or insert their card.<br />
                Once approved, click <strong>Payment Done</strong>.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="btn btn-ghost btn-block"
                onClick={() => { setShowCardModal(false); setPendingCardPayload(null); }}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary btn-block"
                disabled={loading}
                onClick={async () => {
                  setShowCardModal(false);
                  await submitCheckout(pendingCardPayload);
                  setPendingCardPayload(null);
                }}
              >
                {loading ? <span className="spinner" /> : '✅ Payment Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showHeldPanel && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: 'var(--card)', borderRadius: 12, padding: 20, width: 420, maxHeight: '70vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Held Sales</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowHeldPanel(false)}>✕</button>
            </div>
            {heldSales.length === 0 ? (
              <div className="empty-state"><div className="empty-state-text">No held sales</div></div>
            ) : (
              heldSales.map(h => (
                <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{h.item_count} item{h.item_count !== 1 ? 's' : ''}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Held by {h.held_by} · {new Date(h.created_at).toLocaleTimeString()}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-primary btn-sm" onClick={() => handleResumeSale(h.id)}>Resume</button>
                    <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => handleDeleteHeld(h.id)}>✕</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default POSPage;
