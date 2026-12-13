import {useI18n} from '@/components/I18nProvider'
import styles from './PrintVariantCounts.module.css'

const states={
  active:['Activas','Active'],ready:['Listas','Ready'],draft:['Borradores','Drafts'],archived:['Archivadas','Archived'],
}

export default function PrintVariantCounts({counts}){
  const {t,lang}=useI18n()
  if(!counts)return null
  if(!counts.total)return <p className={styles.empty}>{t('0 variantes vinculadas','0 linked variants')}</p>
  const {products,total}=counts
  const keys=Object.keys(states).filter(key=>counts[key])
  return <details className={styles.counts}>
    <summary>
      <strong>{total} {total===1?t('variante','variant'):t('variantes','variants')}</strong>
      <span> · {products.length} {products.length===1?t('producto','product'):t('productos','products')}</span>
      <span className={styles.bar} aria-hidden="true">{keys.map(key=><span key={key} className={styles[key]} style={{flex:counts[key]}}/>)}</span>
      <span className={styles.legend}>{keys.map(key=><span key={key}><i className={styles[key]}/>{t(...states[key])} {counts[key]}</span>)}</span>
    </summary>
    {products.map(product=><div className={styles.product} key={product.id}>
      <a href={'/admin/products?id='+product.id}>{lang==='en' && product.titleEn || product.titleEs}</a>
      <strong>{product.total}</strong>
      <span>{keys.filter(key=>product[key]).map(key=>t(...states[key])+' '+product[key]).join(' · ')}</span>
    </div>)}
    <p>{t('Incluye archivadas. El estado activo no garantiza venta en todos los mercados.','Includes archived variants. Active status does not guarantee availability in every market.')}</p>
  </details>
}
