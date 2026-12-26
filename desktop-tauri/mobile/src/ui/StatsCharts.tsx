import { useEffect, useRef, useState, type RefObject } from 'react'
import { formatCompact, formatNumber } from '../core/format'
import { t } from '../core/i18n'
import {
  CHART_RATE,
  CHART_SPEED,
  CHART_TOKENS,
  dateShort,
  niceAxis,
  type CacheTrendRow,
  type TrendMetric,
  type TrendPoint,
} from '../core/stats'

/** 图表宽度跟随容器（窄屏不缩放文字）。 */
export function useElementWidth<T extends HTMLElement>(fallback = 330): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = () => {
      const next = Math.round(node.getBoundingClientRect().width)
      if (next > 0) setWidth(previous => (Math.abs(previous - next) >= 1 ? next : previous))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

function axisTickText(value: number, metric: TrendMetric): string {
  if (metric === 'requests') return formatNumber(Math.round(value))
  return formatCompact(value)
}

function rateTickText(value: number): string {
  return `${Math.round(value * 100)}%`
}

function speedTickText(value: number): string {
  if (value === 0) return '0'
  return value >= 100 ? String(Math.round(value)) : String(Number(value.toFixed(1)))
}

function chartEmpty(text: string, height: number) {
  return (
    <div className='fc-chart-empty' style={{ minHeight: height }}>
      <span>{text}</span>
    </div>
  )
}

/** 柱状（堆叠）/ 折线：按天用量趋势。点按绘图区选择某一天。 */
export function TrendChart({
  days,
  metric,
  chartType,
  selectedIndex,
  onSelect,
  height = 196,
}: {
  days: TrendPoint[]
  metric: TrendMetric
  chartType: 'bar' | 'line'
  selectedIndex: number | null
  onSelect: (index: number) => void
  height?: number
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>(340)
  if (!days.length || !days.some(day => day.total > 0)) {
    return chartEmpty(t('所选范围内暂无请求'), height)
  }
  const W = Math.max(240, width)
  const H = height
  const left = 46
  const right = 10
  const top = 12
  const bottom = 24
  const plotW = Math.max(40, W - left - right)
  const plotH = Math.max(40, H - top - bottom)
  const peak = days.reduce((max, day) => Math.max(max, day.total), 0)
  const axis = niceAxis(peak, 0)
  const max = axis.max
  const yOf = (value: number) => top + plotH - (Math.min(max, Math.max(0, value)) / max) * plotH
  const stepX = plotW / Math.max(1, days.length)
  const xCenter = (index: number) => left + (index + 0.5) * stepX
  const barW = Math.max(2, Math.min(22, stepX * 0.62))
  const average = days.reduce((sum, day) => sum + day.total, 0) / days.length

  const labelCount = Math.min(days.length, W < 300 ? 4 : 5)
  const labelIndexes = new Set<number>()
  if (days.length <= labelCount) {
    for (let index = 0; index < days.length; index += 1) labelIndexes.add(index)
  } else {
    for (let k = 0; k < labelCount; k += 1) {
      labelIndexes.add(Math.round((k * (days.length - 1)) / Math.max(1, labelCount - 1)))
    }
  }

  const linePoints = days.map((day, index) => `${xCenter(index)},${yOf(day.total)}`).join(' ')
  const areaPath = days.length > 1
    ? `M ${xCenter(0)} ${yOf(0)} L ${days.map((day, index) => `${xCenter(index)} ${yOf(day.total)}`).join(' L ')} L ${xCenter(days.length - 1)} ${yOf(0)} Z`
    : ''

  return (
    <div className='fc-chart-wrap' ref={ref}>
      <svg
        className='fc-chart-svg'
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role='img'
        aria-label={metric === 'requests' ? t('按天请求趋势') : t('按天 Token 趋势')}
      >
        {axis.ticks.map(tick => (
          <g key={tick}>
            <line
              x1={left}
              x2={left + plotW}
              y1={yOf(tick)}
              y2={yOf(tick)}
              stroke='var(--fc-divider)'
              strokeWidth={1}
            />
            <text
              x={left - 7}
              y={yOf(tick) + 3.5}
              textAnchor='end'
              fontSize={10}
              fill='var(--fc-text-tertiary)'
            >
              {axisTickText(tick, metric)}
            </text>
          </g>
        ))}

        {peak > 0 ? (
          <line
            x1={left}
            x2={left + plotW}
            y1={yOf(average)}
            y2={yOf(average)}
            stroke='var(--fc-text-tertiary)'
            strokeWidth={1}
            strokeDasharray='4 4'
            opacity={0.6}
          />
        ) : null}

        {selectedIndex !== null && selectedIndex >= 0 && selectedIndex < days.length ? (
          <rect
            x={left + selectedIndex * stepX}
            y={top - 2}
            width={stepX}
            height={plotH + 2}
            rx={Math.min(6, stepX / 3)}
            fill='var(--fc-primary)'
            opacity={0.08}
          />
        ) : null}

        {chartType === 'bar' ? (
          days.map((day, dayIndex) => {
            let cursor = 0
            const x = xCenter(dayIndex) - barW / 2
            return (
              <g key={`${day.date}-${dayIndex}`}>
                {day.segments.map((segment, segmentIndex) => {
                  if (!(segment.value > 0)) return null
                  const bottomValue = cursor
                  cursor += segment.value
                  const yTop = yOf(cursor)
                  const yBottom = yOf(bottomValue)
                  const segmentHeight = Math.max(0.6, yBottom - yTop)
                  return (
                    <rect
                      key={`${segment.name}-${segmentIndex}`}
                      x={x}
                      y={yTop}
                      width={barW}
                      height={segmentHeight}
                      fill={segment.color}
                      rx={segmentIndex === day.segments.length - 1 ? Math.min(2.5, barW / 2) : 0}
                    />
                  )
                })}
              </g>
            )
          })
        ) : (
          <g>
            {days.length > 1 ? <path d={areaPath} fill='var(--fc-primary)' opacity={0.08} /> : null}
            <polyline
              points={linePoints}
              fill='none'
              stroke='var(--fc-primary)'
              strokeWidth={2.2}
              strokeLinejoin='round'
              strokeLinecap='round'
            />
            {days.length === 1 || (selectedIndex !== null && selectedIndex >= 0 && selectedIndex < days.length) ? (
              <circle
                cx={xCenter(selectedIndex !== null && selectedIndex >= 0 && selectedIndex < days.length ? selectedIndex : 0)}
                cy={yOf(days[selectedIndex !== null && selectedIndex >= 0 && selectedIndex < days.length ? selectedIndex : 0].total)}
                r={3.5}
                fill='var(--fc-primary)'
                stroke='var(--fc-card)'
                strokeWidth={2}
              />
            ) : null}
          </g>
        )}

        {days.map((day, index) => (
          labelIndexes.has(index) ? (
            <text
              key={`label-${day.date}-${index}`}
              x={xCenter(index)}
              y={H - 8}
              textAnchor='middle'
              fontSize={10.5}
              fill='var(--fc-text-tertiary)'
            >
              {dateShort(day.date)}
            </text>
          ) : null
        ))}

        <rect
          x={left}
          y={top}
          width={plotW}
          height={plotH}
          fill='transparent'
          style={{ cursor: 'pointer', touchAction: 'manipulation' }}
          onClick={event => {
            const box = event.currentTarget.getBoundingClientRect()
            const ratio = Math.min(0.9999, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)))
            onSelect(Math.min(days.length - 1, Math.floor(ratio * days.length)))
          }}
        />
      </svg>
    </div>
  )
}

/** 近 24 小时缓存趋势：命中率（左轴）、Token / 输出速度（右轴），可逐条显示或隐藏。 */
export function CacheTrendChart({
  rows,
  visible,
  selectedIndex,
  onSelect,
  height = 214,
}: {
  rows: CacheTrendRow[]
  visible: { rate: boolean; tokens: boolean; speed: boolean }
  selectedIndex: number | null
  onSelect: (index: number) => void
  height?: number
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>(340)
  const hasRate = rows.some(row => row.rate !== null)
  const hasTokens = rows.some(row => row.tokens !== null)
  const hasSpeed = rows.some(row => row.speed !== null)
  const showRate = visible.rate && hasRate
  const showTokens = visible.tokens && hasTokens
  const showSpeed = visible.speed && hasSpeed
  if (!rows.length || (!showRate && !showTokens && !showSpeed)) {
    return chartEmpty(t('暂无缓存趋势数据'), height)
  }

  const W = Math.max(260, width)
  const H = height
  const top = 12
  const bottom = 24
  const left = 40
  const primary: 'rate' | 'tokens' | 'speed' = showRate ? 'rate' : showTokens ? 'tokens' : 'speed'
  const rightSeries: Array<'tokens' | 'speed'> = []
  if (showTokens && primary !== 'tokens') rightSeries.push('tokens')
  if (showSpeed && primary !== 'speed') rightSeries.push('speed')
  const rightGap = 7
  const rightWidth = rightSeries.length
    ? rightGap + rightSeries.reduce((sum, item) => sum + (item === 'tokens' ? 46 : 44), 0) + 4
    : 2
  const plotW = Math.max(30, W - left - rightWidth)
  const plotH = Math.max(40, H - top - bottom)

  const ratePeak = rows.reduce((max, row) => Math.max(max, row.rate ?? 0), 0)
  const tokenPeak = rows.reduce((max, row) => Math.max(max, row.tokens ?? 0), 0)
  const speedPeak = rows.reduce((max, row) => Math.max(max, row.speed ?? 0), 0)
  const rateAxis = niceAxis(ratePeak, 1)
  const tokenAxis = niceAxis(tokenPeak, 0)
  const speedAxis = niceAxis(speedPeak, 0)
  const primaryAxis = primary === 'rate' ? rateAxis : primary === 'tokens' ? tokenAxis : speedAxis

  const x = (index: number) => left + (rows.length <= 1 ? plotW / 2 : (index / (rows.length - 1)) * plotW)
  const yWith = (value: number, axisMax: number) => top + plotH - (Math.min(axisMax, Math.max(0, value)) / axisMax) * plotH
  const yRate = (value: number) => yWith(value, rateAxis.max)
  const yTokens = (value: number) => yWith(value, tokenAxis.max)
  const ySpeed = (value: number) => yWith(value, speedAxis.max)

  const pathOf = (values: Array<number | null>, yOf: (value: number) => number): string => {
    const parts: string[] = []
    let open = false
    values.forEach((value, index) => {
      if (value === null) {
        open = false
        return
      }
      parts.push(`${open ? 'L' : 'M'} ${x(index).toFixed(1)} ${yOf(value).toFixed(1)}`)
      open = true
    })
    return parts.join(' ')
  }

  const rates = rows.map(row => row.rate)
  const tokens = rows.map(row => row.tokens)
  const speeds = rows.map(row => row.speed)

  const primaryTickText = (value: number) => {
    if (primary === 'rate') return rateTickText(value)
    if (primary === 'tokens') return formatCompact(value)
    return speedTickText(value)
  }

  const labelCount = W < 300 ? 3 : 4
  const labelIndexes = new Set<number>()
  if (rows.length <= labelCount) {
    for (let index = 0; index < rows.length; index += 1) labelIndexes.add(index)
  } else {
    for (let k = 0; k < labelCount; k += 1) {
      labelIndexes.add(Math.round((k * (rows.length - 1)) / Math.max(1, labelCount - 1)))
    }
  }

  let rightCursor = left + plotW + rightGap
  const rightAxisColumns: Array<{ key: 'tokens' | 'speed'; x: number; axis: { max: number; ticks: number[] }; color: string; text: (value: number) => string }> = []
  for (const item of rightSeries) {
    if (item === 'tokens') {
      rightAxisColumns.push({ key: 'tokens', x: rightCursor, axis: tokenAxis, color: CHART_TOKENS, text: value => formatCompact(value) })
      rightCursor += 46
    } else {
      rightAxisColumns.push({ key: 'speed', x: rightCursor, axis: speedAxis, color: CHART_SPEED, text: speedTickText })
      rightCursor += 44
    }
  }

  const primaryColor = primary === 'rate' ? CHART_RATE : primary === 'tokens' ? CHART_TOKENS : CHART_SPEED
  const selected = selectedIndex !== null && selectedIndex >= 0 && selectedIndex < rows.length ? selectedIndex : null

  return (
    <div className='fc-chart-wrap' ref={ref}>
      <svg
        className='fc-chart-svg'
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role='img'
        aria-label={t('近 24 小时缓存命中率、总 Token 与输出速度趋势')}
      >
        {primaryAxis.ticks.map(tick => (
          <g key={`grid-${tick}`}>
            <line
              x1={left}
              x2={left + plotW}
              y1={yWith(tick, primaryAxis.max)}
              y2={yWith(tick, primaryAxis.max)}
              stroke='var(--fc-divider)'
              strokeWidth={1}
            />
            <text
              x={left - 6}
              y={yWith(tick, primaryAxis.max) + 3.5}
              textAnchor='end'
              fontSize={10}
              fill={primary === 'rate' ? CHART_RATE : primary === 'tokens' ? CHART_TOKENS : CHART_SPEED}
            >
              {primaryTickText(tick)}
            </text>
          </g>
        ))}

        {rightAxisColumns.map(column => (
          column.axis.ticks.map(tick => (
            <text
              key={`${column.key}-${tick}`}
              x={column.x}
              y={yWith(tick, column.axis.max) + 3.5}
              textAnchor='start'
              fontSize={9.5}
              fill={column.color}
            >
              {column.text(tick)}
            </text>
          ))
        ))}

        {selected !== null ? (
          <line
            x1={x(selected)}
            x2={x(selected)}
            y1={top}
            y2={top + plotH}
            stroke='var(--fc-text-tertiary)'
            strokeWidth={1}
            strokeDasharray='3 3'
            opacity={0.65}
          />
        ) : null}

        {showRate ? (
          <path d={pathOf(rates, yRate)} fill='none' stroke={CHART_RATE} strokeWidth={2} strokeLinejoin='round' strokeLinecap='round' />
        ) : null}
        {showTokens ? (
          <path d={pathOf(tokens, yTokens)} fill='none' stroke={CHART_TOKENS} strokeWidth={2} strokeLinejoin='round' strokeLinecap='round' />
        ) : null}
        {showSpeed ? (
          <path d={pathOf(speeds, ySpeed)} fill='none' stroke={CHART_SPEED} strokeWidth={2} strokeLinejoin='round' strokeLinecap='round' />
        ) : null}

        {selected !== null ? (
          <>
            {showRate && rows[selected].rate !== null ? (
              <circle cx={x(selected)} cy={yRate(rows[selected].rate as number)} r={3.4} fill={CHART_RATE} stroke='var(--fc-card)' strokeWidth={2} />
            ) : null}
            {showTokens && rows[selected].tokens !== null ? (
              <circle cx={x(selected)} cy={yTokens(rows[selected].tokens as number)} r={3.4} fill={CHART_TOKENS} stroke='var(--fc-card)' strokeWidth={2} />
            ) : null}
            {showSpeed && rows[selected].speed !== null ? (
              <circle cx={x(selected)} cy={ySpeed(rows[selected].speed as number)} r={3.4} fill={CHART_SPEED} stroke='var(--fc-card)' strokeWidth={2} />
            ) : null}
          </>
        ) : null}

        {rows.map((row, index) => (
          labelIndexes.has(index) ? (
            <text
              key={`hour-${row.hour}-${index}`}
              x={x(index)}
              y={H - 8}
              textAnchor='middle'
              fontSize={10.5}
              fill='var(--fc-text-tertiary)'
            >
              {row.label}
            </text>
          ) : null
        ))}

        <rect
          x={left}
          y={top}
          width={plotW}
          height={plotH}
          fill='transparent'
          style={{ cursor: 'pointer', touchAction: 'manipulation' }}
          onClick={event => {
            const box = event.currentTarget.getBoundingClientRect()
            const ratio = Math.min(0.9999, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)))
            onSelect(rows.length <= 1 ? 0 : Math.round(ratio * (rows.length - 1)))
          }}
        />
      </svg>
    </div>
  )
}

/** 图表下方/上方的可点选图例开关。 */
export function ChartToggle({
  label,
  color,
  active,
  onClick,
}: {
  label: string
  color: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type='button'
      className={`fc-chart-toggle ${active ? 'is-active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <i style={{ background: color }} />
      <span>{label}</span>
    </button>
  )
}
