import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { corsJson, corsPreflight } from '@/lib/cors';
import { asLang } from '@/lib/i18n';
import {
  APPOINTMENT_HORIZON_DAYS,
  BOOKING_HORIZON_DAYS,
  MAX_PARTY_SIZE,
  STAY_HORIZON_DAYS,
  STAY_MAX_NIGHTS,
  businessTypeOf,
  classSettingsOf,
  currencyOf,
  type Restaurant,
} from '@/lib/types';

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/public/config?restaurant=<id>
 * Widget bootstrap: name, product, language and booking limits.
 */
export async function GET(req: NextRequest) {
  const restaurantId = req.nextUrl.searchParams.get('restaurant');
  if (!restaurantId) return corsJson({ error: 'restaurant is required' }, 400);

  // select('*'): works whether or not migration 0006 has been applied.
  const supabase = createAdminClient();
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .eq('id', restaurantId)
    .single<Restaurant>();

  if (!restaurant) return corsJson({ error: 'Restaurant not found' }, 404);

  const businessType = businessTypeOf(restaurant);
  const base = {
    restaurant: { id: restaurant.id, name: restaurant.name },
    businessType,
    language: asLang(restaurant.language),
    currency: currencyOf(restaurant),
  };

  if (businessType === 'stays') {
    const { data: units } = await supabase
      .from('stay_units')
      .select('max_guests')
      .eq('restaurant_id', restaurant.id)
      .eq('active', true)
      .returns<{ max_guests: number }[]>();
    return corsJson({
      ...base,
      maxGuests: Math.max(1, ...(units ?? []).map((u) => u.max_guests)),
      horizonDays: STAY_HORIZON_DAYS,
      maxNights: STAY_MAX_NIGHTS,
      checkInTime: (restaurant.check_in_time ?? '15:00').slice(0, 5),
      checkOutTime: (restaurant.check_out_time ?? '11:00').slice(0, 5),
    });
  }
  if (businessType === 'classes') {
    // Private sessions are offered next to the classes once a service exists.
    const { count } = await supabase
      .from('services')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurant.id)
      .eq('active', true);
    const rules = classSettingsOf(restaurant);
    return corsJson({
      ...base,
      horizonDays: rules.horizonDays,
      showSpots: rules.showSpots,
      privateSessions: (count ?? 0) > 0,
      privateHorizonDays: APPOINTMENT_HORIZON_DAYS,
    });
  }
  if (businessType === 'appointments') {
    return corsJson({ ...base, horizonDays: APPOINTMENT_HORIZON_DAYS });
  }

  return corsJson({
    ...base,
    maxPartySize: MAX_PARTY_SIZE,
    horizonDays: BOOKING_HORIZON_DAYS,
  });
}
