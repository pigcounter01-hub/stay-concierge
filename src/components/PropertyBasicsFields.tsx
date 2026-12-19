import { useI18n } from '../lib/i18n'
import { formatPhoneNumber, type PropertyBasics } from '../lib/propertyBasics'

const inputClass =
  'min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px] text-neutral-950 placeholder:text-neutral-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100'
const labelClass = 'block text-sm font-bold text-neutral-800'

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label className={labelClass}>
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  )
}

/** 숙소 기본 정보 입력: 기본 정보 / 연락처 / 운영 정보 / 공개 선택 */
export default function PropertyBasicsFields({
  value,
  onChange,
  disabled = false,
}: {
  value: PropertyBasics
  onChange: (next: PropertyBasics) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  const set = (patch: Partial<PropertyBasics>) => onChange({ ...value, ...patch })

  return (
    <fieldset className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
      <legend className="px-1 text-sm font-extrabold text-neutral-950">
        {t('basicsSection')}
      </legend>
      <p className="text-sm leading-relaxed text-neutral-600 break-words">
        {t('basicsHint')}
      </p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t('operatorName')}>
          <input
            value={value.operatorName}
            disabled={disabled}
            onChange={(e) => set({ operatorName: e.target.value })}
            placeholder={t('operatorNamePlaceholder')}
            aria-label={t('operatorName')}
            autoComplete="name"
            maxLength={40}
            className={inputClass}
          />
        </Field>
        <Field label={t('operatorPhone')}>
          <input
            value={value.operatorPhone}
            disabled={disabled}
            onChange={(e) => set({ operatorPhone: e.target.value })}
            onBlur={(e) => set({ operatorPhone: formatPhoneNumber(e.target.value) })}
            placeholder={t('operatorPhonePlaceholder')}
            aria-label={t('operatorPhone')}
            autoComplete="tel"
            inputMode="tel"
            className={inputClass}
          />
        </Field>
        <Field label={t('addressArea')}>
          <input
            value={value.addressArea}
            disabled={disabled}
            onChange={(e) => set({ addressArea: e.target.value })}
            placeholder={t('addressAreaPlaceholder')}
            aria-label={t('addressArea')}
            autoComplete="address-level2"
            maxLength={120}
            className={inputClass}
          />
        </Field>
        <Field label={t('addressDetail')}>
          <input
            value={value.addressDetail}
            disabled={disabled}
            onChange={(e) => set({ addressDetail: e.target.value })}
            placeholder={t('addressDetailPlaceholder')}
            aria-label={t('addressDetail')}
            autoComplete="street-address"
            maxLength={120}
            className={inputClass}
          />
        </Field>
        <Field label={t('unitInfo')}>
          <input
            value={value.unitInfo}
            disabled={disabled}
            onChange={(e) => set({ unitInfo: e.target.value })}
            placeholder={t('unitInfoPlaceholder')}
            aria-label={t('unitInfo')}
            maxLength={40}
            className={inputClass}
          />
        </Field>
        <Field label={t('operatorEmail')}>
          <input
            type="email"
            value={value.operatorEmail}
            disabled={disabled}
            onChange={(e) => set({ operatorEmail: e.target.value })}
            placeholder={t('operatorEmailPlaceholder')}
            aria-label={t('operatorEmail')}
            autoComplete="email"
            className={inputClass}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:grid-cols-3">
          <Field label={t('checkInTime')}>
            <input
              type="time"
              value={value.checkInTime}
              disabled={disabled}
              onChange={(e) => set({ checkInTime: e.target.value })}
              aria-label={t('checkInTime')}
              className={inputClass}
            />
          </Field>
          <Field label={t('checkOutTime')}>
            <input
              type="time"
              value={value.checkOutTime}
              disabled={disabled}
              onChange={(e) => set({ checkOutTime: e.target.value })}
              aria-label={t('checkOutTime')}
              className={inputClass}
            />
          </Field>
          <Field label={t('maxGuests')}>
            <input
              type="number"
              min={1}
              max={50}
              value={value.maxGuests ?? ''}
              disabled={disabled}
              onChange={(e) =>
                set({
                  maxGuests: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              aria-label={t('maxGuests')}
              inputMode="numeric"
              className={inputClass}
            />
          </Field>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex min-h-11 items-center gap-2 text-[15px] font-bold text-neutral-800">
          <input
            type="checkbox"
            checked={value.showAddressPublic}
            disabled={disabled}
            onChange={(e) => set({ showAddressPublic: e.target.checked })}
            className="h-5 w-5"
          />
          {t('showAddressPublic')}
        </label>
        <label className="flex min-h-11 items-center gap-2 text-[15px] font-bold text-neutral-800">
          <input
            type="checkbox"
            checked={value.showContactPublic}
            disabled={disabled}
            onChange={(e) => set({ showContactPublic: e.target.checked })}
            className="h-5 w-5"
          />
          {t('showContactPublic')}
        </label>
      </div>
    </fieldset>
  )
}
