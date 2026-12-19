type Options = Record<string,unknown>
function obj(value: unknown): Options {
  return value && typeof value === 'object' ? value as Options : {}
}
function map(value: unknown, format: (part: Options) => Options) {
  return Array.isArray(value) ? value.map(part => format(obj(part))) : format(obj(value))
}

// Canvas cannot resolve CSS variables. Use the same palette as the page
// and merge component options without mutating the page's computed data.
export function chartOptions(input: Options, dark: boolean, reduceMotion: boolean) {
  const text = dark ? '#c1d4cf' : '#516b65'
  const grid = dark ? '#34494b' : '#e3ebe9'
  const axis = (a: Options) => ({
    ...a,
    axisLabel: { ...obj(a.axisLabel), color:text, hideOverlap:true, fontSize:11 },
    splitLine: { ...obj(a.splitLine), lineStyle:{ color:grid } },
    axisLine: { ...obj(a.axisLine), lineStyle:{ color:grid } },
  })
  const config: Options = {
    color: dark
      ? ['#70d7b5','#f0bc69','#80b9f6','#e7a38e','#ae99e9','#74c7d4']
      : ['#147c69','#c48628','#497eb7','#d87654','#8e79b7','#59a6b1'],
    animationDuration:320, animationDurationUpdate:200, ...input,
    textStyle: { color:text, ...obj(input.textStyle) },
    animation:!reduceMotion && input.animation !== false,
  }
  for (const key of ['xAxis','yAxis']) if (input[key]) config[key] = map(input[key], axis)
  if (input.legend) config.legend = map(input.legend, legend => ({
    ...legend, textStyle:{ ...obj(legend.textStyle), color:text, fontSize:12 },
    pageTextStyle:{ color:text }, pageIconColor:text, pageIconInactiveColor:grid,
  }))
  if (input.tooltip) config.tooltip = {
    ...obj(input.tooltip), confine:true, renderMode:'richText', backgroundColor:dark ? '#1f3434' : '#fff',
    borderColor:grid, textStyle:{ color:text, fontSize:12 },
  }
  if (dark && input.series) config.series = map(input.series, series => {
    const next = { ...series }
    const colors: Record<string,string> = {
      '#4C7E67':'#76d8b8', '#3F765C':'#76d8b8', '#C44536':'#ff897e',
      '#D24A3A':'#ff897e', '#C8A75B':'#efc477', '#969799':'#acc2bc',
    }
    for (const key of ['lineStyle','itemStyle']) {
      const style = obj(series[key])
      if (typeof style.color === 'string' && colors[style.color]) next[key] = { ...style, color:colors[style.color] }
    }
    return next
  })
  return config
}
