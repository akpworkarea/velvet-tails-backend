const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Indian mobile: accepts "98765 43210", "+91-9876543210", "09876543210" -> "9876543210" */
export const normalizePhone = (raw) => {
  let d = String(raw ?? '').replace(/[^\d]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
};

/**
 * Validates + normalises a shipping address (checkout and the address book share this).
 * Bad phone/pincode would only fail later at the courier, so they are rejected up front.
 * @returns {{ value: object } | { error: string }}
 */
export const validateAddress = (a, { withLabel = false } = {}) => {
  if (!a || typeof a !== 'object') return { error: 'Shipping address is required' };

  const name = clean(a.name), street = clean(a.street), city = clean(a.city), state = clean(a.state);
  if (name.length < 2 || name.length > 60) return { error: 'Name must be 2-60 characters' };
  if (street.length < 5 || street.length > 200) return { error: 'Street address must be 5-200 characters' };
  if (city.length < 2 || city.length > 60) return { error: 'City is required' };
  if (state.length < 2 || state.length > 60) return { error: 'State is required' };

  const phone = normalizePhone(a.phone);
  if (!phone) return { error: 'Enter a valid 10-digit mobile number' };

  const pincode = clean(a.pincode);
  if (!/^[1-9]\d{5}$/.test(pincode)) return { error: 'Enter a valid 6-digit pincode' };

  const value = { name, phone, street, city, state, pincode, country: clean(a.country) || 'India' };
  if (withLabel) value.label = clean(a.label).slice(0, 30) || 'Home';
  return { value };
};
