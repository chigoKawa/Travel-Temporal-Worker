import Decimal from 'decimal.js';
import { UnifiedFlightOffer, Price, TravelerPricing, TravelerPrice } from '../types/unified';
import { fetchConversionRate } from '../services/api-clients/backend-client';

// Set precision for all Decimal calculations
Decimal.set({ precision: 10, rounding: Decimal.ROUND_HALF_UP });

export async function convertPricesActivity(
  offers: UnifiedFlightOffer[],
  userCurrency: string
): Promise<UnifiedFlightOffer[]> {
  if (!offers.length) {
    return [];
  }

  const sourceCurrency = offers[0].price.currency;
  if (sourceCurrency === userCurrency) {
    return offers; // No conversion needed
  }

  const { rate } = await fetchConversionRate(sourceCurrency, userCurrency);
  const conversionRate = new Decimal(rate);

  return offers.map(offer => convertOfferPrices(offer, userCurrency, conversionRate));
}

function convertOfferPrices(
  offer: UnifiedFlightOffer,
  targetCurrency: string,
  rate: Decimal
): UnifiedFlightOffer {
  return {
    ...offer,
    price: convertPriceObject(offer.price, targetCurrency, rate),
    travelerPricings: offer.travelerPricings.map(tp =>
      convertTravelerPricing(tp, targetCurrency, rate)
    ),
  };
}

function convertPriceObject(price: Price, targetCurrency: string, rate: Decimal): Price {
  return {
    ...price,
    currency: targetCurrency,
    total: new Decimal(price.total).times(rate).toFixed(2),
    base: new Decimal(price.base).times(rate).toFixed(2),
    grandTotal: new Decimal(price.grandTotal).times(rate).toFixed(2),
    fees: price.fees?.map(fee => ({
      ...fee,
      amount: new Decimal(fee.amount).times(rate).toFixed(2),
    })),
  };
}

function convertTravelerPricing(
  travelerPricing: TravelerPricing,
  targetCurrency: string,
  rate: Decimal
): TravelerPricing {
  return {
    ...travelerPricing,
    price: convertTravelerPriceObject(travelerPricing.price, targetCurrency, rate),
  };
}

function convertTravelerPriceObject(
  price: TravelerPrice,
  targetCurrency: string,
  rate: Decimal
): TravelerPrice {
  return {
    currency: targetCurrency,
    total: new Decimal(price.total).times(rate).toFixed(2),
    base: new Decimal(price.base).times(rate).toFixed(2),
  };
}
