// Ortak indirim formatlama ve hesaplama yardımcıları
// Hem yüzde (%) hem de önceki fiyat -> yeni fiyat (₺) indirimlerini destekler.

export const formatTRY = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return Number.isInteger(num)
    ? `${num.toLocaleString('tr-TR')}₺`
    : `${num.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}₺`;
};

export const isPriceDiscount = (discount) => {
  if (!discount) return false;
  if (discount.discount_type === 'price') {
    return (
      discount.original_price !== null &&
      discount.original_price !== undefined &&
      discount.discounted_price !== null &&
      discount.discounted_price !== undefined
    );
  }
  return (
    Number(discount.original_price) > 0 &&
    Number(discount.discounted_price) > 0 &&
    Number(discount.discounted_price) < Number(discount.original_price)
  );
};

export const calculateSavingsPercent = (originalPrice, discountedPrice) => {
  const orig = Number(originalPrice);
  const disc = Number(discountedPrice);
  if (!Number.isFinite(orig) || !Number.isFinite(disc) || orig <= 0 || disc < 0 || disc >= orig) {
    return 0;
  }
  return Math.round(((orig - disc) / orig) * 100);
};

export const getDiscountRate = (discount) => {
  if (!discount) return 0;
  if (isPriceDiscount(discount)) {
    return calculateSavingsPercent(discount.original_price, discount.discounted_price) || Number(discount.rate || 0);
  }
  return Number(discount.rate ?? discount.discount_rate ?? 0);
};

// Tek satırlık özet etiket: "%20" veya "150₺ → 99₺"
export const formatDiscountBadge = (discount) => {
  if (!discount) return '';
  if (isPriceDiscount(discount)) {
    return `${formatTRY(discount.original_price)} → ${formatTRY(discount.discounted_price)}`;
  }
  const rate = getDiscountRate(discount);
  if (rate > 0) return `%${rate}`;
  return discount.title || '';
};

// Kısa rozet metni: "%20 İNDİRİM" veya "99₺ (150₺ yerine)"
export const formatDiscountShort = (discount) => {
  if (!discount) return '';
  if (isPriceDiscount(discount)) {
    const pct = calculateSavingsPercent(discount.original_price, discount.discounted_price);
    return pct > 0
      ? `${formatTRY(discount.original_price)} → ${formatTRY(discount.discounted_price)} (%${pct})`
      : `${formatTRY(discount.original_price)} → ${formatTRY(discount.discounted_price)}`;
  }
  const rate = getDiscountRate(discount);
  return rate > 0 ? `%${rate} İndirim` : (discount.title || 'Özel Fırsat');
};
