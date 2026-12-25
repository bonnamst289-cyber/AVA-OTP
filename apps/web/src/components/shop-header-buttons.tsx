"use client";

import { Heart, ShoppingCart } from "lucide-react";
import { useShop } from "@/components/shop-context";

export function ShopHeaderButtons() {
  const { cartCount, wishlistCount, openDrawer } = useShop();

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => openDrawer("wishlist")}
        className="relative grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
        aria-label="Open wishlist"
      >
        <Heart className={`h-4 w-4 ${wishlistCount > 0 ? "fill-rose-500 text-rose-500" : ""}`} />
        {wishlistCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm">
            {wishlistCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => openDrawer("cart")}
        className="relative grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
        aria-label="Open cart"
      >
        <ShoppingCart className="h-4 w-4" />
        {cartCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-teal-600 px-1 text-[10px] font-bold text-white shadow-sm">
            {cartCount}
          </span>
        )}
      </button>
    </div>
  );
}
