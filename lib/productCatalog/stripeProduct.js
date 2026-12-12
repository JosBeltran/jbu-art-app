// One Stripe product per published variant, shared across markets. Prices
// remain inline so the server's market price book stays authoritative.
export async function catalogProduct(stripe,item) {
  const id = 'jbu_print_' + item.variantId.replaceAll('-','')
  let product
  try {
    product = await stripe.products.retrieve(id)
  } catch (error) {
    if (error.code !== 'resource_missing') throw error
    try {
      product = await stripe.products.create({
        id, name:item.title, description:item.variantTitle || undefined,
        images:item.image.startsWith('https://') ? [item.image] : [],
        metadata:{catalog_variant_id:item.variantId},
      })
    } catch (race) {
      if (race.code !== 'resource_already_exists') throw race
      product = await stripe.products.retrieve(id)
    }
  }
  if (!product.active || product.metadata?.catalog_variant_id !== item.variantId)
    throw new Error('stripe_product_mismatch')
  return id
}
