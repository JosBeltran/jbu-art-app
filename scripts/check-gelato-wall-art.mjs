// Read-only provider sample. Never creates a cart, quote order, product or cache row.
import {gelatoAdapter} from '../lib/productCatalog/providers.js'
import {presentationExclusion,normalizeMatrixCandidate} from '../lib/productCatalog/presentations.js'
import {PRINT_SIZE_CATALOG,artworkPrintFormatMatches} from '../lib/artworkPrintSizes.js'
import {studioCountryAllowed} from '../lib/productCatalog/studioDiscovery.js'

if(!process.env.GELATO_API_KEY){
  console.error('BLOCKED: GELATO_API_KEY')
  process.exitCode=2
}else{
  const client=gelatoAdapter(process.env.GELATO_API_KEY)
  const families={'metallic':'metal','fine-art':'fine_art_print','fine-art-framed-poster':'framed_print','framed-canvas':'framed_canvas'}
  for(const [catalogId,family] of Object.entries(families)){
    const binding={provider:'gelato',catalogId,family,filters:{}}
    const page=await client.search({category:catalogId,offset:0,limit:12})
    const product=page.items.find(p=>p.variants.some(v=>!presentationExclusion(binding,p,v)))
    if(!product){console.log({catalogId,status:'no eligible sample on first page'});continue}
    const detail=await client.product(product.externalId)
    const variant=detail.variants.find(v=>v.externalVariantId===product.externalId)
    if(!variant || detail.externalId!==product.externalId || presentationExclusion(binding,detail,variant)){
      console.log({catalogId,status:'unverified detail'});continue
    }
    const normalized=normalizeMatrixCandidate(variant,binding)
    const sizes=Object.keys(PRINT_SIZE_CATALOG).filter(size_code=>artworkPrintFormatMatches(normalized,{size_code}))
    const variantId=variant.externalVariantId
    console.log({catalogId,variantId,family:normalized.commercialFamily,sizes,width:normalized.widthMm,height:normalized.heightMm,attributes:variant.attributes})
    for(const [country,currency] of [['MX','MXN'],['US','USD'],['SE','SEK']]){
      if(![product,detail].every(p=>studioCountryAllowed({countries:p.supportedCountries},country))){
        console.log({country,status:'market excluded'});continue
      }
      const {manufacturingMinor}=await client.marketPrice({variantId,country,currency})
      const prices=manufacturingMinor==null?{}:await client.marketShipping({variantIds:[variantId],country,currency})
      console.log({country,currency,manufacturingMinor,shippingMinor:prices[variantId]?.shippingMinor??null})
    }
  }
}
