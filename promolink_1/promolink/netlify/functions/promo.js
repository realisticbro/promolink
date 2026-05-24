// netlify/functions/promo.js
// Dipanggil dari frontend via: /.netlify/functions/promo?brand=superga&collection=sale-1
// Server yang hit Shopify, bukan browser — jadi tidak ada CORS issue.

const BRANDS = {
  superga:   { baseUrl: "https://superga.id",        name: "Superga" },
  erigo:     { baseUrl: "https://erigostore.co.id",   name: "Erigo" },
  reebok:    { baseUrl: "https://reebok.id",          name: "Reebok Indonesia" },
  compass:   { baseUrl: "https://compass.id",         name: "Compass" },
  eiger:     { baseUrl: "https://eigeradventure.com", name: "Eiger" },
  brodo:     { baseUrl: "https://brodo.id",           name: "Brodo" },
  elhaus:    { baseUrl: "https://elhaus.id",          name: "Elhaus" },
  damnilove: { baseUrl: "https://damnilove.com",      name: "Damn! I Love Indonesia" },
};

function calcDiscount(price, compareAt) {
  if (!compareAt || compareAt <= price) return null;
  return Math.round(((compareAt - price) / compareAt) * 100);
}

function parseProduct(product, brand, brandSlug) {
  const variants = product.variants || [];
  let bestVariant = null;
  let bestDiscount = -Infinity;

  for (const v of variants) {
    const price = parseFloat(v.price);
    const cmp = parseFloat(v.compare_at_price);
    const disc = calcDiscount(price, cmp);
    if (disc !== null && disc > bestDiscount) {
      bestDiscount = disc;
      bestVariant = v;
    }
  }
  if (!bestVariant) bestVariant = variants[0];
  if (!bestVariant) return null;

  const price = parseFloat(bestVariant.price);
  const compareAt = parseFloat(bestVariant.compare_at_price) || null;
  const disc = calcDiscount(price, compareAt);

  return {
    id: `${brandSlug}_${product.id}`,
    brand: brand.name,
    brandSlug,
    title: product.title,
    handle: product.handle,
    url: `${brand.baseUrl}/products/${product.handle}`,
    image: product.images?.[0]?.src || null,
    price,
    compareAt,
    discountPercent: disc,
    discountLabel: disc ? `${disc}% OFF` : "SALE",
    available: variants.some(v => v.available),
    tags: product.tags || [],
  };
}

exports.handler = async (event) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=3600", // cache 1 jam di CDN
  };

  // Handle preflight
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  const params = event.queryStringParameters || {};
  const brandSlug = params.brand;
  const collection = params.collection || "sale";

  // Mode: ambil semua brand sekaligus kalau tidak ada ?brand=
  if (!brandSlug) {
    // Return daftar brand yang tersedia
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ brands: Object.keys(BRANDS) }),
    };
  }

  const brand = BRANDS[brandSlug];
  if (!brand) {
    return {
      statusCode: 404,
      headers,
      body: JSON.stringify({ error: `Brand "${brandSlug}" tidak ditemukan` }),
    };
  }

  const url = `${brand.baseUrl}/collections/${collection}/products.json?limit=250`;

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; PromoLink/1.0)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (res.status === 404) {
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ brand: brandSlug, collection, promos: [], found: false }),
      };
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    const products = data.products || [];
    const promos = products
      .map(p => parseProduct(p, brand, brandSlug))
      .filter(Boolean);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        brand: brandSlug,
        brandName: brand.name,
        collection,
        promos,
        total: promos.length,
        found: true,
      }),
    };

  } catch (err) {
    return {
      statusCode: 200, // tetap 200 supaya frontend tidak crash
      headers,
      body: JSON.stringify({
        brand: brandSlug,
        collection,
        promos: [],
        found: false,
        error: err.message,
      }),
    };
  }
};
