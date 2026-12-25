/**
 * 同步首选项在 localStorage 里的键（storage 门面再加数据环境前缀）。已装用户的数据就按这些名字存着，改一个字就丢一项。
 * 新加一项放进 PREF_KEYS，撤销日志自动记它。
 */
export const PREF_KEYS = {
  customTags: 'fitlog_custom_tags',
  customExercises: 'fitlog_custom_exercises',
  exerciseNotes: 'fitlog_exercise_notes',
  exerciseOverrides: 'fitlog_exercise_overrides',
  exerciseMetricConfigs: 'fitlog_metric_configs',
  metricAuto: 'fitlog_metric_auto',
  starredExercises: 'fitlog_starred_exercises',
  tagRenameOverrides: 'fitlog_tag_rename_overrides',
  unit: 'fitlog_unit',
  lang: 'fitlog_lang',
  avatar: 'fitlog_avatar_data_url',
  appPrefs: 'fitlog_app_prefs',
} as const;

/** 各块最后改动的时刻，同步合并按它们判谁新；不进撤销日志，撤销之后统一改成现在 */
export const PREF_STAMP_KEYS = {
  prefs: 'fitlog_prefs_last_update',
  metrics: 'fitlog_metrics_last_update',
  starred: 'fitlog_starred_last_update',
  appPrefs: 'fitlog_app_prefs_last_update',
} as const;

/** 旧版存用户名和头像的那份（AvatarContext） */
export const CURRENT_USER_KEY = 'fitlog_current_user';
