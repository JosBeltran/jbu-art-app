import WallArtMockup from '@/components/admin/productCatalog/WallArtMockup'
import { useI18n } from '@/components/I18nProvider'
import { catalogMoney } from '@/lib/productCatalog/commerce'
import { customerPrintChoices, customerPrintLabel } from '@/lib/productCatalog/customerPrintConfiguration'
import { wallItemDimensions } from '@/lib/productCatalog/wallSpace'
import styles from './WallSpace.module.css'

export default function CompositionSummary({ items, pricing=false, priceError=false, shopping=false }) {
  const { t, locale } = useI18n()
  const measurement = new Intl.NumberFormat(locale, {maximumFractionDigits:1})

  return <section className={styles.compositionSummary} data-shopping={shopping} aria-label={t('Resumen de la selección','Selection summary')}>
    {items.length ?
      <table className={styles.ticket}>
        <thead><tr>
          <th scope="col">{t('Imagen','Image')}</th>
          <th scope="col">{t('Configuración','Configuration')}</th>
        </tr></thead>
        <tbody>
          {items.map(({ id, row, title, pending, price, pricing:loading=pricing, priceError:failed=priceError })=>{
            const choices=row.savedConfiguration || (row.variant ? customerPrintChoices(row.variant) : null)
            const dimensions=wallItemDimensions(row.geometry).map(value=>measurement.format(value)).join(' × ')+' cm'
            const fields={size:t('Tamaño','Size'),paper:t('Papel','Paper'),frame:t('Marco','Frame'),border:t('Borde','Border')}
            const detail=choices ? (shopping ? ['size','paper','frame','border'] : ['paper','frame','border'])
              .filter(field=>choices[field])
              .map(field=>({field,label:fields[field],value:customerPrintLabel(field,choices[field],t)})) : []
            return <tr key={id}>
              <td>
                {row.image && <div className={styles.ticketPreview} aria-hidden="true">
                  <WallArtMockup image={row.image} alt="" variant={row.geometry}
                    fit="contain" previewWidth={90} imageSizes={shopping ? "(max-width: 48rem) 26vw, 160px" : "(max-width: 68rem) 60vw, 600px"}
                    borderMm={row.geometry.borderMm} framed={row.geometry.framed} />
                </div>}
              </td>
              <th scope="row" className={styles.ticketDetails}>
                <strong>{title}</strong>
                <small>{dimensions}</small>
                {shopping ? <dl className={styles.ticketSpecs}>{detail.map(({field,label,value})=>
                  <div key={field}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                  : detail.length>0 && <small>{detail.map(item=>item.value).join(' · ')}</small>}
                <div className={styles.ticketAmount}>{loading ? t('Actualizando precio…','Updating price…')
                  : failed ? t('Precio sin confirmar','Price unconfirmed') : price ? catalogMoney(price.amountMinor,price.currency,locale)
                    : pending ? t('En solicitud','Requested') : t('No disponible para este mercado','Unavailable in this market')}</div>
              </th>
            </tr>
          })}
        </tbody>
      </table>
    : <p>{t('Aún no hay piezas en la selección.','There are no pieces in the selection yet.')}</p>}
  </section>
}
