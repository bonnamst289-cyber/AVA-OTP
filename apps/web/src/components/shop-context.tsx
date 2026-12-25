"use client";

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import Link from "next/link";
import { Heart, Minus, Plus, ShoppingCart, Trash2, X, ArrowRight, Sparkles } from "lucide-react";
import { formatMoney, formatNumber } from "@/lib/format";

export interface ShopItem {
  id: string; // durationId
  serviceId: string;
  serviceName: string;
  packageId: string;
  packageName: string;
  tier: string;
  durationMonths: number;
  price: number;
  currency: string;
  credits: number;
  unitLabel: string;
  quantity: number;
}

interface ShopContextValue {
  cart: ShopItem[];
  wishlist: Omit<ShopItem, "quantity">[];
  cartCount: number;
  wishlistCount: number;
  addToCart: (item: Omit<ShopItem, "quantity">) => void;
  removeFromCart: (id: string) => void;
  updateQty: (id: string, delta: number) => void;
  clearCart: () => void;
  toggleWishlist: (item: Omit<ShopItem, "quantity">) => void;
  isWishlisted: (id: string) => boolean;
  openDrawer: (drawer: "cart" | "wishlist" | null) => void;
  drawer: "cart" | "wishlist" | null;
}

const ShopContext = createContext<ShopContextValue | null>(null);

const CART_KEY = "ava_otp_cart_v1";
const WISH_KEY = "ava_otp_wishlist_v1";

export function ShopProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<ShopItem[]>([]);
  const [wishlist, setWishlist] = useState<Omit<ShopItem, "quantity">[]>([]);
  const [drawer, setDrawer] = useState<"cart" | "wishlist" | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const savedCart = localStorage.getItem(CART_KEY);
      const savedWish = localStorage.getItem(WISH_KEY);
      if (savedCart) setCart(JSON.parse(savedCart));
      if (savedWish) setWishlist(JSON.parse(savedWish));
    } catch {
      // ignore corrupted storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
      localStorage.setItem(WISH_KEY, JSON.stringify(wishlist));
    } catch {
      // ignore quota errors
    }
  }, [cart, wishlist, hydrated]);

  const addToCart = useCallback((item: Omit<ShopItem, "quantity">) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.id === item.id);
      if (existing) {
        return prev.map((i) => (i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [...prev, { ...item, quantity: 1 }];
    });
    setDrawer("cart");
  }, []);

  const removeFromCart = useCallback((id: string) => {
    setCart((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const updateQty = useCallback((id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0),
    );
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const toggleWishlist = useCallback((item: Omit<ShopItem, "quantity">) => {
    setWishlist((prev) => {
      const exists = prev.some((i) => i.id === item.id);
      if (exists) return prev.filter((i) => i.id !== item.id);
      return [...prev, item];
    });
  }, []);

  const isWishlisted = useCallback((id: string) => wishlist.some((i) => i.id === id), [wishlist]);

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const wishlistCount = wishlist.length;

  const totalsByCurrency = cart.reduce<Record<string, number>>((acc, item) => {
    acc[item.currency] = (acc[item.currency] ?? 0) + item.price * item.quantity;
    return acc;
  }, {});

  return (
    <ShopContext.Provider
      value={{
        cart,
        wishlist,
        cartCount,
        wishlistCount,
        addToCart,
        removeFromCart,
        updateQty,
        clearCart,
        toggleWishlist,
        isWishlisted,
        openDrawer: setDrawer,
        drawer,
      }}
    >
      {children}

      {drawer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="animate-fade-in fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setDrawer(null)}
          />
          <aside className="animate-slide-in-right relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                {drawer === "cart" ? (
                  <ShoppingCart className="h-5 w-5 text-teal-600" />
                ) : (
                  <Heart className="h-5 w-5 text-rose-500" />
                )}
                <h2 className="text-base font-extrabold text-slate-900">
                  {drawer === "cart" ? `Your Cart (${cartCount})` : `Wishlist (${wishlistCount})`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {drawer === "cart" ? (
                cart.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400">
                      <ShoppingCart className="h-6 w-6" />
                    </span>
                    <p className="mt-4 text-sm font-bold text-slate-900">Your cart is empty</p>
                    <p className="mt-1 text-xs text-slate-500">Add Email OTP, SMS OTP, Calling, or AI Chatbot packages.</p>
                    <Link href="/pricing" onClick={() => setDrawer(null)} className="btn-primary btn-sm mt-4">
                      Browse Packages
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {cart.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-teal-200"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-wide text-teal-700">
                              {item.serviceName} · {item.durationMonths}m
                            </p>
                            <p className="text-sm font-bold text-slate-900">{item.packageName}</p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {formatNumber(item.credits * item.quantity)} {item.unitLabel}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.id)}
                            className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, -1)}
                              className="grid h-6 w-6 place-items-center rounded text-slate-600 hover:bg-slate-100"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-bold text-slate-900">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, 1)}
                              className="grid h-6 w-6 place-items-center rounded text-slate-600 hover:bg-slate-100"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <p className="text-sm font-black text-slate-900">
                            {formatMoney(item.price * item.quantity, item.currency)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : wishlist.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <span className="grid h-14 w-14 place-items-center rounded-2xl bg-rose-50 text-rose-400">
                    <Heart className="h-6 w-6" />
                  </span>
                  <p className="mt-4 text-sm font-bold text-slate-900">No saved packages yet</p>
                  <p className="mt-1 text-xs text-slate-500">Tap the heart icon on any package to save it for later.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {wishlist.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-rose-200"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-teal-700">
                            {item.serviceName} · {item.durationMonths}m
                          </p>
                          <p className="text-sm font-bold text-slate-900">{item.packageName}</p>
                          <p className="mt-0.5 text-xs font-semibold text-slate-700">
                            {formatMoney(item.price, item.currency)} · {formatNumber(item.credits)} {item.unitLabel}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleWishlist(item)}
                          className="rounded-lg p-1 text-rose-500 transition hover:bg-rose-50"
                          aria-label="Remove from wishlist"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          addToCart(item);
                          toggleWishlist(item);
                        }}
                        className="btn-primary btn-sm mt-3 w-full"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" /> Move to Cart
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {drawer === "cart" && cart.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50 p-5">
                <div className="space-y-1.5">
                  {Object.entries(totalsByCurrency).map(([currency, total]) => (
                    <div key={currency} className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-600">Subtotal ({currency})</span>
                      <span className="text-lg font-black text-slate-900">{formatMoney(total, currency)}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-500">
                  <Sparkles className="h-3 w-3 text-teal-600" /> Verified server-side activation in Billing Dashboard.
                </p>
                <div className="mt-4 flex gap-2">
                  <button type="button" onClick={clearCart} className="btn-ghost btn-sm">
                    Clear
                  </button>
                  <Link
                    href={`/dashboard/billing?package=${encodeURIComponent(cart[0].packageId)}&duration=${encodeURIComponent(cart[0].id)}`}
                    onClick={() => setDrawer(null)}
                    className="btn-primary flex-1"
                  >
                    Checkout <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </ShopContext.Provider>
  );
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error("useShop must be used inside ShopProvider");
  return ctx;
}
