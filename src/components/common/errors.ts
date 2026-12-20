/** 把 unknown 类型的异常转成可展示的中文/英文文案（各分区共用，勿放进具体分区以免产生跨 chunk 循环依赖）。 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}