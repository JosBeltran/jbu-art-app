import WallArtMockup from '@/components/admin/productCatalog/WallArtMockup'
import { useI18n } from '@/components/I18nProvider'
import { catalogMoney } from '@/lib/productCatalog/commerce'
import { customerPrintChoices, customerPrintLabel } from '@/lib/productCatalog/customerPrintConfiguration'
import { wallItemDimensions } from '@/lib/productCatalog/wallSpace'
import styles from './WallSpace.module.css'

export default function CompositionSummary({ items, total, country, currency }) {
  const { t, locale } = useI18n()
  const ready = items.filter(item => item.price).length
  const pending = items.filter(item => item.pending).length
  const market = [country, currency].filter(Boolean).join(' · ')
  const measurement = new Intl.NumberFormat(locale, {maximumFractionDigits:1})

  return <section className={styles.compositionSummary} aria-label={t('Resumen de la selección','Selection summary')}>
    <div className={styles.ticketHeader}>
      <h3>{t('Resumen de la selección','Selection summary')}</h3>
      {market && <span>{market}</span>}
    </div>
    {items.length ? <>
      <p>{t('Piezas','Pieces')} {items.length} · {t('Listas para compra','Ready to buy')} {ready} · {t('En solicitud','Requested')} {pending}</p>
      <table className={styles.ticket}>
        <thead><tr><th scope="col">{t('Configuración','Configuration')}</th><th scope="col">{t('Importe','Amount')}</th></tr></thead>
        <tbody>
          {items.map(({ id, row, title, pending, price })=>{
            const choices=row.variant ? customerPrintChoices(row.variant) : null
            const dimensions=wallItemDimensions(row.geometry).map(value=>measurement.format(value)).join(' × ')+' cm'
            const detail=choices ? ['paper','frame','border'].filter(field=>choices[field])
              .map(field=>customerPrintLabel(field,choices[field],t)) : []
            return <tr key={id}>
              <th scope="row">
                <div className={styles.ticketItem}>
                  {row.image && <div className={styles.ticketThumbnail} aria-hidden="true">
                    <WallArtMockup image={row.image} alt="" variant={row.geometry}
                      fit={row.geometry.fit==='cover'?'cover':'contain'} borderMm={row.geometry.borderMm} framed={row.geometry.framed} />
                  </div>}
                  <div>
                    <strong>{title}</strong>
                    <small>{dimensions}</small>
                    {detail.length>0 && <small>{detail.join(' · ')}</small>}
                  </div>
                </div>
              </th>
              <td>{price ? catalogMoney(price.amountMinor,price.currency,locale)
                : pending ? t('En solicitud','Requested') : t('Solo visualización','Preview only')}</td>
            </tr>
          })}
        </tbody>
        <tfoot>
          <tr><th scope="row">{t('Total de la selección','Selection total')}</th>
            <td>{ready ? catalogMoney(total,currency,locale) : '—'}</td></tr>
        </tfoot>
      </table>
    </> : <p>{t('Aún no hay piezas en la selección.','There are no pieces in the selection yet.')}</p>}
  </section>
}
