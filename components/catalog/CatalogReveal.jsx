'use client'

import {Button} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import styles from '@/app/catalog/Catalog.module.css'

/** @param {{ shown: number, total: number, hasMore: boolean, sentinel: import('react').Ref<HTMLDivElement>, reveal: () => void }} props */
export default function CatalogReveal({shown,total,hasMore,sentinel,reveal}) {
  const {t}=useI18n()
  if (!total) return null
  return <div className={styles.catalogReveal}>
    <p className="cds--visually-hidden" role="status">
      {t(`Mostrando ${shown} de ${total} obras`,`Showing ${shown} of ${total} artworks`)}
    </p>
    {hasMore && <div ref={sentinel}>
      <Button kind="tertiary" size="sm" onClick={reveal}>{t('Mostrar más obras','Show more artworks')}</Button>
    </div>}
  </div>
}
