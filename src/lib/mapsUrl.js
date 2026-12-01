// Tüm sayfalarda (Ana Sayfa, Mekanlar, Mekan Detay) aynı Google Maps konumunu açan ortak yardımcı.
export const getVenueMapsUrl = (venue) => {
  if (!venue) return null;
  if (venue.google_maps_url && venue.google_maps_url.trim()) {
    return venue.google_maps_url.trim();
  }
  if (venue.lat && venue.lng) {
    return `https://www.google.com/maps/dir/?api=1&destination=${venue.lat},${venue.lng}`;
  }
  if (venue.address && venue.address.trim()) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(venue.address.trim())}`;
  }
  if (venue.name && venue.name.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name.trim())}`;
  }
  return null;
};
