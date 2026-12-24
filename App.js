import { getTaskForDate, updateTaskForDate, preserveTaskDefinitionOnEdit } from './domain/taskDefinition';
import { reconcileSubtaskEntries } from './domain/subtaskEditor';
import { normalizeNotePrivacy, protectNoteForDisplay, setNoteProtection } from './domain/notePrivacy';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  AccessibilityInfo,
  Animated,
  AppState,
  BackHandler,
  Easing,
  Platform,
  Image,
  FlatList,
  LayoutAnimation,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  UIManager,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import * as FileSystem from 'expo-file-system/legacy';
import {
  addDays,
  addMonths as addMonthsDateFns,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  getWeeksInMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import {
  loadDayMoods,
  loadNotes,
  loadHistory,
  loadMonthImages,
  loadMoodAppearance,
  loadTasks,
  loadUserSettings,
  replaceStoredAppData,
  saveDayMoods,
  saveNotes,
  saveMoodAppearance,
  saveHistory,
  saveMonthImages,
  saveTasks,
  saveUserSettings,
} from './storage';
import AddHabitSheet from './components/AddHabitSheet';
import { DEFAULT_USER_SETTINGS } from './constants/userSettings';
import { getNavigationBarThemeForTab } from './constants/navigation';
import { darkenColor, lightenColor } from './utils/colorUtils';
import { getMoodMarker, getReflectionPhotos } from './utils/moodUtils';
import {
  getDateKey,
  getMonthId,
  getMonthStart,
  normalizeDateValue,
} from './utils/dateUtils';
import {
  appendScheduleVersion,
  getCurrentScheduleVersion,
  getTaskOccurrencesForDate,
  getTaskTimeForDate,
  isTaskDayCompleted,
  restartScheduleAt,
  shouldTaskAppearOnDate,
  withScheduleMirror,
} from './domain/taskSchedule';
import { getOccurrenceKey, getTaskListKey, getTaskOccurrenceKey } from './utils/taskTimeUtils';
import {
  createCenteredDateWindow,
  getCalendarDayOffset,
} from './utils/todayNavigationUtils';
import { getInterruptedTaskReorderOffset } from './utils/taskReorderUtils';
import { clampValue } from './utils/mathUtils';
import {
  clearExpiredRepeatEnd,
  getSubtaskCompletionStatus,
  getTaskCompletionStatus,
  getTaskTagDisplayLabel,
  normalizeTaskTagKey,
  isPassiveTaskType,
  isReminderTimeElapsed,
  isTaskExpired,
  isTaskInactive,
  reconcileQuantumCompletionState,
  reconcileTaskProgressOnEdit,
  restoreDeletedTaskAtIndex,
  shouldCountTaskTowardsCompletion,
  shouldResetStreakAfterPause,
  normalizeRepeatConfig,
} from './utils/taskUtils';
import { getTimerTotalSeconds, toMinutes } from './utils/timeUtils';
import {
  backfillTaskTitlesInHistory,
  createTaskHistoryDetails,
  prependHistoryEntry,
} from './utils/historyUtils';
import {
  migrateLegacyTaskNotes,
  normalizeNoteCollection,
  removeNote,
  saveNoteFromEditor,
} from './domain/notes';
import { getWeekdayInitials, translations } from './constants/i18n';
import { styles } from './styles/appStyles';
import {
  NOTIFICATIONS_SUPPORTED,
  USE_NATIVE_DRIVER,
} from './constants/app';
import {
  triggerImpact,
  triggerSelection,
  triggerSuccessFeedback,
} from './utils/feedbackUtils';
import {
  shouldTriggerCompletionCelebration,
  willProgressReachCompletion,
} from './utils/celebrationUtils';
import { calculateProfileStats } from './utils/profileStatsUtils';
import StreakFlame from './components/StreakFlame';
import { measureSynchronous } from './utils/performanceUtils';
import { buildTaskReminderContent } from './utils/notificationUtils';
import { AnimatedPressable } from './components/animatedComponents';
import ConfettiOverlay from './components/ConfettiOverlay';
import StickyMonthHeader from './components/StickyMonthHeader';
import CalendarMonthItem from './components/CalendarMonthItem';
import ReflectionFeed from './components/ReflectionFeed';
import CustomizeCalendarModal from './components/CustomizeCalendarModal';
import DayReportModal from './components/DayReportModal';
import TaskDetailModal from './components/TaskDetailModal';
import ProfileTaskDetailModal from './components/ProfileTaskDetailModal';
import ActivityTimelineModal from './components/ActivityTimelineModal';
import LocalSummaryModal from './components/LocalSummaryModal';
import ProfileTasksModal from './components/ProfileTasksModal';
import ProfileFilterSheet from './components/ProfileFilterSheet';
import SwipeableTaskCard from './components/SwipeableTaskCard';
import ReflectionSheet from './components/ReflectionSheet';
import SettingsSheet from './components/SettingsSheet';
import PerformanceChart from './components/PerformanceChart';
import AppErrorBoundary from './components/AppErrorBoundary';
import UndoSnackbar from './components/UndoSnackbar';
import { focusPriorityForDate, selectTodayRows } from './domain/todayModes';
import TodayModes, { useVisibleCards } from './components/TodayModes';
import DiscoverScreen from './components/DiscoverScreen';
import MetricsScreen from './components/MetricsScreen';
import { normalizeMetricWorkspace } from './domain/metricWorkspace';
import FirstRunOnboarding from './components/FirstRunOnboarding';
import NotesScreen from './components/NotesScreen';
import { CALENDAR_DAY_SIZE, WEEKDAY_ROW_HEIGHT } from './constants/layout';
import {
  cancelTaskReminders,
  getTaskNotificationIds,
  getTaskReminderFingerprint,
  reconcileTaskReminderSchedules,
  scheduleTaskReminders,
} from './services/reminderService';
import {
  exportAppBackup,
  exportDiaryTextFile,
  prepareImportedBackupData,
  selectLatestAppBackupFromDirectory,
} from './services/backupService';
import {
  buildDiaryTextExport,
  getDiaryExportFileName,
} from './utils/diaryExportUtils';
import { authenticateDiaryAccess } from './services/diaryPrivacyService';
import { migrateImportedTemplateTasks } from './utils/templateUtils';


const habitImage = require('./assets/add-habit.png');
const reflectionImage = require('./assets/add-reflection.png');
const TASK_DELETE_UNDO_DURATION_MS = 6000;
// Card recém-concluído fica no lugar por este tempo antes de descer para o fim
// da lista: dá para ver o anel da sequência e o check onde a pessoa tocou.
const COMPLETED_CARD_HOLD_MS = 3000;
const PROFILE_OVERALL_FILTER_ITEM = Object.freeze({ id: '__overall__' });
const PROFILE_FILTER_MORE_ITEM = Object.freeze({ id: '__more__' });
const TODAY_VISIBLE_DATE_RADIUS = 3;
const TODAY_DATE_WINDOW_RADIUS = 45;
const TODAY_DATE_TRANSITION_OUT_MS = 240;
const TODAY_DATE_TRANSITION_IN_MS = 280;
// Depois dos 3s parado, o card sai do repouso: entrada e saida suaves, sem o
// arranque seco do ease-out curto.
const TODAY_TASK_REORDER_MS = 560;
// A troca de lugar é animada pela plataforma (LayoutAnimation), não pelo
// FLIP em translateY. No Android o setValue de um valor nativo é enfileirado
// e executado na thread de UI no frame seguinte, enquanto o layout do Fabric
// é aplicado no mount: sem ordem garantida entre os dois, o card aparecia no
// lugar novo por um quadro e voltava. Animando a própria mudança de layout
// não existe corrida. O FLIP fica no código, desligado, como referência.
// Desligado: no aparelho o LayoutAnimation não animou nada (troca seca).
// Fica o FLIP, que anima, com a corrida ocasional a investigar no aparelho.
const USE_LAYOUT_ANIMATION_FOR_REORDER = false;
const TODAY_TASK_REORDER_LAYOUT_ANIMATION = {
  duration: TODAY_TASK_REORDER_MS,
  update: { type: LayoutAnimation.Types.easeInEaseOut },
};
if (Platform.OS === 'android') {
  UIManager.setLayoutAnimationEnabledExperimental?.(true);
}
const DIARY_BACKGROUND_LOCK_DELAY_MS = 5 * 60 * 1000;

const INITIAL_STORAGE_LOAD_FAILURES = {
  tasks: true,
  settings: true,
  history: true,
  images: true,
  moods: true,
  appearance: true,
  notes: true,
};

const buildCalendarMonthItem = (id, baseDate) => {
  const date = getMonthStart(baseDate);
  const monthStart = startOfMonth(date);
  const monthEnd = endOfMonth(date);
  const days = eachDayOfInterval({
    start: startOfWeek(monthStart),
    end: endOfWeek(monthEnd),
  });

  return {
    id,
    date,
    monthId: getMonthId(date),
    monthIndex: date.getMonth(),
    days,
  };
};

// Versões antigas salvavam a URI do cache do ImagePicker direto; o Android
// limpa esse cache e as imagens somem. Na abertura, resgatamos o que ainda
// existe copiando para o documentDirectory (permanente). Se o arquivo já foi
// apagado, a URI vira null para o app voltar ao emoji em vez de imagem quebrada.
const isVolatileCacheUri = (uri) =>
  typeof uri === 'string' && uri.startsWith('file://') && uri.includes('/cache/');

const rescueCachedImage = async (uri, prefix) => {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) {
      return null;
    }
    const extension = uri.split('.').pop().split(/[#?]/)[0] || 'jpg';
    const destination = `${FileSystem.documentDirectory}${prefix}_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}.${extension}`;
    await FileSystem.copyAsync({ from: uri, to: destination });
    return destination;
  } catch (error) {
    console.warn('Failed to rescue cached image', error);
    return uri;
  }
};

const migrateCachedImages = async (storedTasks, storedImages) => {
  let tasks = storedTasks;
  let images = storedImages;

  if (Array.isArray(storedTasks)) {
    tasks = await Promise.all(
      storedTasks.map(async (task) => {
        if (!isVolatileCacheUri(task?.customImage)) {
          return task;
        }
        const rescuedUri = await rescueCachedImage(task.customImage, 'custom_habit_icon');
        return rescuedUri === task.customImage ? task : { ...task, customImage: rescuedUri };
      })
    );
  }

  if (storedImages && typeof storedImages === 'object') {
    const entries = await Promise.all(
      Object.entries(storedImages).map(async ([key, uri]) => {
        if (!isVolatileCacheUri(uri)) {
          return [key, uri];
        }
        return [key, await rescueCachedImage(uri, `custom_month_${key}`)];
      })
    );
    images = Object.fromEntries(entries);
  }

  return { tasks, images };
};

// Apaga imagens nossas (custom_habit_icon_*/custom_month_*/custom_mood_*) que
// nada referencia mais — ex.: tarefa deletada, imagem trocada ou expressão
// removida. Só considera cada prefixo quando os dados dele carregaram bem.
const cleanupOrphanImageFiles = async (
  storedTasks,
  storedImages,
  storedMoods,
  storedAppearance,
  storedNotes
) => {
  try {
    const dir = FileSystem.documentDirectory;
    if (!dir) {
      return;
    }
    const referenced = new Set();
    (storedTasks ?? []).forEach((task) => {
      if (typeof task?.customImage === 'string') {
        referenced.add(task.customImage.split('/').pop());
      }
    });
    Object.values(storedImages ?? {}).forEach((uri) => {
      if (typeof uri === 'string') {
        referenced.add(uri.split('/').pop());
      }
    });
    // Humores: referenciados pela aparência dos níveis ou por qualquer
    // reflexão de dia (imagem legada ou foto do dia).
    const moodsLoaded = storedMoods !== undefined && storedAppearance !== undefined;
    if (moodsLoaded) {
      Object.values(storedAppearance ?? {}).forEach((uri) => {
        if (typeof uri === 'string') {
          referenced.add(uri.split('/').pop());
        }
      });
      Object.values(storedMoods ?? {}).forEach((mood) => {
        if (typeof mood?.image === 'string') {
          referenced.add(mood.image.split('/').pop());
        }
        getReflectionPhotos(mood).forEach((uri) => {
          referenced.add(uri.split('/').pop());
        });
      });
    }
    const notesLoaded = storedNotes !== undefined;
    if (notesLoaded) {
      (storedNotes ?? []).forEach((note) => {
        (Array.isArray(note?.images) ? note.images : []).forEach((uri) => {
          if (typeof uri === 'string') {
            referenced.add(uri.split('/').pop());
          }
        });
      });
    }
    const fileNames = await FileSystem.readDirectoryAsync(dir);
    const orphans = fileNames.filter(
      (name) =>
        (name.startsWith('custom_habit_icon_') ||
          name.startsWith('custom_month_') ||
          (moodsLoaded && name.startsWith('custom_mood_')) ||
          (notesLoaded && name.startsWith('custom_note_'))) &&
        !referenced.has(name)
    );
    await Promise.all(
      orphans.map((name) =>
        FileSystem.deleteAsync(`${dir}${name}`, { idempotent: true }).catch(() => {})
      )
    );
  } catch (error) {
    console.warn('Failed to clean up orphan images', error);
  }
};

if (NOTIFICATIONS_SUPPORTED) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}




function ScheduleApp() {
  const [userSettings, setUserSettings] = useState(DEFAULT_USER_SETTINGS);
  const [todayMode, setTodayMode] = useState('all');
  const [activeTab, setActiveTab] = useState(DEFAULT_USER_SETTINGS.activeTab);
  // Aba calendar tem dois modos: grade de meses ou feed de reflexões.
  const [calendarViewMode, setCalendarViewMode] = useState('calendar');
  const [hasMountedFeed, setHasMountedFeed] = useState(false);
  const [hasShownCalendarList, setHasShownCalendarList] = useState(false);
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [isFabMenuMounted, setIsFabMenuMounted] = useState(false);
  const [isHabitSheetOpen, setIsHabitSheetOpen] = useState(false);
  const [habitSheetMode, setHabitSheetMode] = useState('create');
  const [habitSheetInitialTask, setHabitSheetInitialTask] = useState(null);
  const [isCustomizeCalendarOpen, setCustomizeCalendarOpen] = useState(false);
  const [isProfileTasksOpen, setProfileTasksOpen] = useState(false);
  const [isActivityOpen, setActivityOpen] = useState(false);
  const [isLocalSummaryOpen, setLocalSummaryOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  });
  const [todayDateWindowAnchor, setTodayDateWindowAnchor] = useState(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  });
  const [pendingTodayDateKey, setPendingTodayDateKey] = useState(null);
  const [isTodayPageTransitioning, setIsTodayPageTransitioning] = useState(false);
  const todayPageTransitioningRef = useRef(false);
  const todayPageTransitionSequenceRef = useRef(0);
  const todayDayStripRef = useRef(null);
  const todayPageTranslateX = useRef(new Animated.Value(0)).current;
  const todayPageOpacity = useRef(new Animated.Value(1)).current;
  // A troca de categoria movimenta apenas os cards. A troca de dia continua
  // usando os valores da pagina inteira (cabecalho, filtros e conteudo).
  const todayCardsTranslateX = useRef(new Animated.Value(0)).current;
  const todayCardsOpacity = useRef(new Animated.Value(1)).current;
  const todayContentTranslateX = useMemo(
    () => Animated.add(todayPageTranslateX, todayCardsTranslateX),
    [todayCardsTranslateX, todayPageTranslateX]
  );
  const todayContentOpacity = useMemo(
    () => Animated.multiply(todayPageOpacity, todayCardsOpacity),
    [todayCardsOpacity, todayPageOpacity]
  );
  const [tasks, setTasks] = useState([]);
  const [reportDate, setReportDate] = useState(null);
  const [activeTaskId, setActiveTaskId] = useState(null);
  const [activeProfileTaskId, setActiveProfileTaskId] = useState(null);
  const [pendingTaskDeletion, setPendingTaskDeletion] = useState(null);
  // Undo do swipe "Arquivar" na aba Hoje (exclusão só existe em Arquivadas).
  const [pendingTaskArchive, setPendingTaskArchive] = useState(null);
  const [selectedTagFilter, setSelectedTagFilter] = useState(
    DEFAULT_USER_SETTINGS.selectedTagFilter
  );
  const language = userSettings.language ?? DEFAULT_USER_SETTINGS.language;
  const t = translations[language] ?? translations.en;
  const [history, setHistory] = useState([]);
  const [customMonthImages, setCustomMonthImages] = useState({});
  // Reflexões diárias: { [dateKey]: { emoji, note, updatedAt } }
  const [dayMoods, setDayMoods] = useState({});
  const [notes, setNotes] = useState([]);
  const [notesUnlocked, setNotesUnlocked] = useState(false);
  const notesPrivacyGenerationRef = useRef(0);
  const notesAuthenticationPendingRef = useRef(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isMetricsOpen, setIsMetricsOpen] = useState(false);
  // Expressões personalizadas (imagens) disponíveis na folha de reflexão.
  const [moodAppearance, setMoodAppearance] = useState({});
  const [reflectionDateKey, setReflectionDateKey] = useState(null);
  // Filtro do Profile: null = visão geral; id de hábito = gráfico/stats dele.
  const [profileFilterId, setProfileFilterId] = useState(null);
  const [isProfileFilterSheetOpen, setProfileFilterSheetOpen] = useState(false);
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [isDiaryUnlocked, setDiaryUnlocked] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  // Evita exibir movimento antes de a preferência de acessibilidade ser carregada.
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(true);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const updateUserSettings = useCallback((updates) => {
    setUserSettings((previous) => ({
      ...previous,
      ...updates,
    }));
  }, []);
  const saveTimeoutRef = useRef(null);
  const settingsSaveTimeoutRef = useRef(null);
  const historySaveTimeoutRef = useRef(null);
  const dayMoodsSaveTimeoutRef = useRef(null);
  const notesSaveTimeoutRef = useRef(null);
  const taskDeleteUndoTimeoutRef = useRef(null);
  const taskArchiveUndoTimeoutRef = useRef(null);
  // Marca quais stores falharam ao carregar, p/ não sobrescrever dado bom com estado vazio
  const loadFailuresRef = useRef({ ...INITIAL_STORAGE_LOAD_FAILURES });
  const storageProtectionAlertShownRef = useRef(false);
  const failedStorageWritesRef = useRef(new Map());
  const storageWriteSequenceRef = useRef(0);
  const latestStorageWriteSequenceRef = useRef(new Map());
  const pendingStorageWriteAlertRef = useRef(false);
  // Espelhos do estado mais recente p/ flush imediato quando o app vai pra background
  const tasksRef = useRef(null);
  const userSettingsRef = useRef(null);
  const historyRef = useRef(null);
  const dayMoodsRef = useRef(null);
  const notesRef = useRef(null);
  const isHydratedRef = useRef(false);
  const reminderReconciliationInFlightRef = useRef(false);
  const pendingReminderReconciliationRef = useRef(null);
  const pendingImportedReminderReconciliationRef = useRef(false);
  const didInitialReminderReconciliationRef = useRef(false);
  const reminderContentSignatureRef = useRef(null);
  const diaryAuthenticationPromiseRef = useRef(null);
  const diaryBackgroundedAtRef = useRef(null);
  const pendingCompletionActionDateRef = useRef(null);
  const taskPositionsRef = useRef(new Map());
  const taskAnimationsRef = useRef(new Map());
  const taskReorderAnimationsRef = useRef(new Map());
  const taskReorderGenerationsRef = useRef(new Map());
  const taskPositionContextRef = useRef(null);
  // Cards cujo deslocamento foi aplicado antes do commit (ver
  // prepareTaskReorderOffsets): o onLayout seguinte confirma e anima.
  const taskPreparedReorderRef = useRef(new Set());
  // Último deslocamento aplicado por card, conhecido no JS. Em valor já
  // ligado ao driver nativo, `stopAnimation(cb)` vai buscar o valor na thread
  // nativa e responde assíncrono — tarde demais para antecipar o FLIP. Sem
  // animação em curso o valor é este; só com animação em curso vale perguntar.
  const taskKnownOffsetsRef = useRef(new Map());
  const isDiaryPrivacyEnabled = userSettings.protectPrivateReflections === true;

  const runDiaryAuthentication = useCallback(async () => {
    if (diaryAuthenticationPromiseRef.current) {
      return diaryAuthenticationPromiseRef.current;
    }

    const authenticationPromise = (async () => {
      const result = await authenticateDiaryAccess(t.diaryPrivacy);
      if (result.success) {
        setDiaryUnlocked(true);
        return true;
      }
      if (result.reason === 'cancelled') {
        return false;
      }
      if (result.reason === 'not_configured') {
        Alert.alert(
          t.diaryPrivacy.notConfiguredTitle,
          t.diaryPrivacy.notConfiguredMessage
        );
        return false;
      }
      if (result.reason === 'unavailable') {
        Alert.alert(t.diaryPrivacy.unavailableTitle, t.diaryPrivacy.unavailableMessage);
        return false;
      }
      Alert.alert(t.diaryPrivacy.failedTitle, t.diaryPrivacy.failedMessage);
      return false;
    })();

    diaryAuthenticationPromiseRef.current = authenticationPromise;
    try {
      return await authenticationPromise;
    } finally {
      if (diaryAuthenticationPromiseRef.current === authenticationPromise) {
        diaryAuthenticationPromiseRef.current = null;
      }
    }
  }, [t.diaryPrivacy]);

  const requestDiaryUnlock = useCallback(async () => {
    if (!isDiaryPrivacyEnabled || isDiaryUnlocked) {
      return true;
    }
    return runDiaryAuthentication();
  }, [isDiaryPrivacyEnabled, isDiaryUnlocked, runDiaryAuthentication]);

  const handleChangeDiaryProtection = useCallback(
    async (shouldProtect) => {
      if (shouldProtect === isDiaryPrivacyEnabled) {
        return true;
      }
      if (!(await runDiaryAuthentication())) {
        return false;
      }
      updateUserSettings({ protectPrivateReflections: shouldProtect });
      setDiaryUnlocked(shouldProtect);
      return true;
    },
    [isDiaryPrivacyEnabled, runDiaryAuthentication, updateUserSettings]
  );

  const handleLockDiaryNow = useCallback(() => {
    setDiaryUnlocked(false);
  }, []);
  const [calendarMonths, setCalendarMonths] = useState(() => {
    const today = new Date();
    const months = [];

    for (let i = -12; i <= 12; i++) {
      months.push(buildCalendarMonthItem(i, addMonthsDateFns(today, i)));
    }

    return months;
  });
  const [visibleCalendarDate, setVisibleCalendarDate] = useState(new Date());
  const [visibleCalendarMonthIds, setVisibleCalendarMonthIds] = useState(
    () => new Set([getMonthId(new Date())])
  );
  const initialCalendarIndex = useMemo(() => {
    const todayId = getMonthId(new Date());
    return calendarMonths.findIndex((month) => getMonthId(month.date) === todayId);
  }, [calendarMonths]);
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isCompact = width < 360;
  const isBottomBarLargeText = fontScale >= 1.6;
  const profileContentWidth = Math.max(0, width - 48);
  const fabSize = isCompact ? 48 : 56;
  const centerGap = isBottomBarLargeText
    ? fabSize * 0.72
    : isCompact
      ? fabSize * 0.8
      : fabSize * 0.95;
  const horizontalPadding = useMemo(() => Math.max(16, Math.min(32, width * 0.06)), [width]);
  const todayDayItemWidth = Math.max(
    1,
    (width - insets.left - insets.right - horizontalPadding * 2) /
      (TODAY_VISIBLE_DATE_RADIUS * 2 + 1)
  );
  const todayPageTravelDistance = Math.max(28, Math.min(72, width * 0.16));
  const bottomBarPadding = useMemo(
    () =>
      isBottomBarLargeText
        ? Math.max(6, Math.min(10, width * 0.02))
        : Math.max(16, horizontalPadding * 0.75),
    [horizontalPadding, isBottomBarLargeText, width]
  );
  const iconSize = isCompact ? 18 : 20;
  const cardSize = isCompact ? 136 : 152;
  const cardHeight = isCompact ? 192 : 208;
  const cardIconSize = isCompact ? 60 : 72;
  const cardSpacing = isCompact ? 16 : 24;
  const cardBorderRadius = isCompact ? 30 : 34;
  const cardVerticalOffset = isCompact ? 150 : 174;
  const fabHaloSize = fabSize + (isCompact ? 26 : 30);
  const fabBaseSize = fabSize + (isCompact ? 14 : 18);
  const fabIconSize = isCompact ? 28 : 30;
  const HEADER_HEIGHT = 100;
  // Espaço real ocupado fora da grade: 10 do cabeçalho e 32 do container.
  // Antes, 12 desses pontos vinham do `gap` da lista e não eram incluídos no
  // getItemLayout, então o initialScrollIndex parava antes do mês atual.
  // A linha de iniciais dos dias da semana também conta p/ o getItemLayout.
  const MARGINS = 42;
  const BASE_HEIGHT = HEADER_HEIGHT + MARGINS + WEEKDAY_ROW_HEIGHT;
  const buildMonthLayouts = useCallback((months) => {
    let currentOffset = 0;
    const layouts = months.map((month, index) => {
      const weeks = getWeeksInMonth(month.date);
      const length = BASE_HEIGHT + weeks * CALENDAR_DAY_SIZE;
      const layout = { length, offset: currentOffset, index };
      currentOffset += length;
      return layout;
    });

    return layouts;
  }, [BASE_HEIGHT]);
  const monthLayouts = useMemo(() => {
    return buildMonthLayouts(calendarMonths);
  }, [buildMonthLayouts, calendarMonths]);
  const monthLayoutsRef = useRef(monthLayouts);
  useEffect(() => {
    monthLayoutsRef.current = monthLayouts;
  }, [monthLayouts]);

  const getItemLayout = useCallback(
    (data, index) => {
      const cachedLayout = monthLayoutsRef.current[index];
      if (cachedLayout) {
        return cachedLayout;
      }
      if (!data?.[index]) {
        return { length: 0, offset: 0, index };
      }
      const previousLayout = monthLayoutsRef.current[index - 1];
      const offset = previousLayout ? previousLayout.offset + previousLayout.length : 0;
      const weeks = getWeeksInMonth(data[index].date);
      const length = BASE_HEIGHT + weeks * CALENDAR_DAY_SIZE;
      const layout = { length, offset, index };
      monthLayoutsRef.current[index] = layout;
      return layout;
    },
    [BASE_HEIGHT]
  );
  const currentDayKey = useMemo(() => getDateKey(currentTime), [currentTime]);
  const today = useMemo(() => normalizeDateValue(currentDayKey), [currentDayKey]);
  const todayKey = currentDayKey;
  const selectedDateKey = useMemo(() => getDateKey(selectedDate), [selectedDate]);
  const previousTodayKeyRef = useRef(todayKey);

  useEffect(() => {
    const previousTodayKey = previousTodayKeyRef.current;
    if (previousTodayKey === todayKey) {
      return;
    }

    // Se o usuário estava acompanhando "hoje", acompanha a virada do dia.
    // Uma data histórica escolhida manualmente permanece selecionada.
    setSelectedDate((previousSelectedDate) =>
      getDateKey(previousSelectedDate) === previousTodayKey
        ? new Date(today)
        : previousSelectedDate
    );
    previousTodayKeyRef.current = todayKey;
  }, [today, todayKey]);

  useEffect(() => {
    // currentTime decide a expiração de lembretes e também a virada do dia.
    // Devolver o mesmo objeto enquanto o minuto não muda evita re-renderizar
    // o app inteiro a cada segundo.
    const updateCurrentTime = () => {
      setCurrentTime((previous) => {
        const now = new Date();
        return Math.floor(now.getTime() / 60000) === Math.floor(previous.getTime() / 60000)
          ? previous
          : now;
      });
    };
    const timerId = setInterval(updateCurrentTime, 10000);
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        updateCurrentTime();
      }
    });

    return () => {
      clearInterval(timerId);
      appStateSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!isDiaryPrivacyEnabled) {
      diaryBackgroundedAtRef.current = null;
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'inactive' || nextState === 'background') {
        if (diaryBackgroundedAtRef.current == null) {
          diaryBackgroundedAtRef.current = Date.now();
        }
        return;
      }
      if (nextState === 'active') {
        const backgroundedAt = diaryBackgroundedAtRef.current;
        diaryBackgroundedAtRef.current = null;
        if (
          backgroundedAt != null &&
          Date.now() - backgroundedAt >= DIARY_BACKGROUND_LOCK_DELAY_MS
        ) {
          setDiaryUnlocked(false);
        }
      }
    });

    return () => subscription.remove();
  }, [isDiaryPrivacyEnabled]);

  const isSelectedToday = selectedDateKey === todayKey;
  const selectedDateLabel = useMemo(() => {
    if (isSelectedToday) {
      return t.tabs.today;
    }
    const locale = language === 'pt' ? 'pt-BR' : 'en-US';
    const weekday = selectedDate.toLocaleDateString(locale, { weekday: 'long' });
    return weekday.charAt(0).toUpperCase() + weekday.slice(1);
  }, [isSelectedToday, language, selectedDate, t.tabs.today]);
  const selectedDateEyebrow = useMemo(() => {
    const locale = language === 'pt' ? 'pt-BR' : 'en-US';
    return selectedDate
      .toLocaleDateString(locale, { day: 'numeric', month: 'long' })
      .toUpperCase();
  }, [language, selectedDate]);
  useEffect(() => {
    const monthStart = getMonthStart(selectedDate);
    setCalendarMonths((previous) => {
      const exists = previous.some(({ date }) => getMonthId(date) === getMonthId(monthStart));
      if (exists) {
        return previous;
      }
      const nextId = previous.reduce((max, month) => Math.max(max, month.id), -1) + 1;
      const updated = [...previous, buildCalendarMonthItem(nextId, monthStart)];
      return updated.sort((a, b) => a.date.getTime() - b.date.getTime());
    });
  }, [selectedDate]);
  const weekDays = useMemo(() => {
    return createCenteredDateWindow(todayDateWindowAnchor, TODAY_DATE_WINDOW_RADIUS).map((date) => {
      const key = getDateKey(date);
      const dayTasks = tasks.filter((task) => shouldTaskAppearOnDate(task, date));
      const scoredTasks = dayTasks.filter(shouldCountTaskTowardsCompletion);
      const allCompleted =
        scoredTasks.length > 0 && scoredTasks.every((task) => isTaskDayCompleted(task, date));
      return {
        date,
        key,
        label: getWeekdayInitials(language)[date.getDay()],
        dayNumber: date.getDate(),
        accessibilityLabel: date.toLocaleDateString(
          language === 'pt' ? 'pt-BR' : 'en-US',
          { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
        ),
        allCompleted,
      };
    });
  }, [language, tasks, todayDateWindowAnchor]);
  const selectedDateOffsetFromWindow = getCalendarDayOffset(
    todayDateWindowAnchor,
    selectedDate
  );
  const selectedDateWindowIndex = clampValue(
    TODAY_DATE_WINDOW_RADIUS + selectedDateOffsetFromWindow,
    TODAY_VISIBLE_DATE_RADIUS,
    weekDays.length - TODAY_VISIBLE_DATE_RADIUS - 1
  );
  const selectedDateWindowOffset =
    (selectedDateWindowIndex - TODAY_VISIBLE_DATE_RADIUS) * todayDayItemWidth;

  useEffect(() => {
    if (isTodayPageTransitioning) {
      return;
    }
    if (
      Math.abs(selectedDateOffsetFromWindow) >
      TODAY_DATE_WINDOW_RADIUS - TODAY_VISIBLE_DATE_RADIUS
    ) {
      setTodayDateWindowAnchor(new Date(selectedDate));
      return;
    }
    todayDayStripRef.current?.scrollToOffset({
      offset: selectedDateWindowOffset,
      animated: false,
    });
  }, [
    isTodayPageTransitioning,
    selectedDate,
    selectedDateOffsetFromWindow,
    selectedDateWindowOffset,
  ]);
  // Calcula somente os meses visíveis e seus vizinhos. A primeira abertura
  // antes percorria 25 meses × dias × tarefas de forma síncrona, bloqueando a UI.
  const calendarStatusStoreRef = useRef({
    tasksRef: null,
    dayStatusCache: new Map(),
    lastResult: { calendarDayStatusByKey: {}, calendarMonthStatusSignatureById: {} },
  });
  const isCalendarTabActive = activeTab === 'calendar';
  const canAnimateCalendarSurface =
    isCalendarTabActive &&
    calendarViewMode === 'calendar' &&
    !prefersReducedMotion &&
    !reportDate &&
    !reflectionDateKey &&
    !isHabitSheetOpen &&
    !isSettingsOpen &&
    !isCustomizeCalendarOpen;
  const animatedCalendarMonthIds = useMemo(() => {
    if (!canAnimateCalendarSurface || calendarMonths.length === 0) {
      return new Set();
    }

    const visibleIndex = calendarMonths.findIndex((month) =>
      visibleCalendarMonthIds.has(month.monthId)
    );
    const centerIndex = visibleIndex >= 0
      ? visibleIndex
      : Math.max(0, initialCalendarIndex);
    const activeIds = new Set();
    for (let offset = -2; offset <= 2; offset += 1) {
      const month = calendarMonths[centerIndex + offset];
      if (month) {
        activeIds.add(month.monthId);
      }
    }
    return activeIds;
  }, [
    calendarMonths,
    canAnimateCalendarSurface,
    initialCalendarIndex,
    visibleCalendarMonthIds,
  ]);
  const calendarStatusMonths = useMemo(() => {
    if (!isCalendarTabActive || calendarMonths.length === 0) {
      return [];
    }

    const visibleIndexes = calendarMonths.reduce((indexes, month, index) => {
      if (visibleCalendarMonthIds.has(month.monthId)) {
        indexes.push(index);
      }
      return indexes;
    }, []);
    if (visibleIndexes.length === 0) {
      visibleIndexes.push(initialCalendarIndex >= 0 ? initialCalendarIndex : 0);
    }

    const indexesToCalculate = new Set();
    visibleIndexes.forEach((index) => {
      for (let offset = -1; offset <= 1; offset += 1) {
        const candidate = index + offset;
        if (candidate >= 0 && candidate < calendarMonths.length) {
          indexesToCalculate.add(candidate);
        }
      }
    });

    return calendarMonths.filter((_, index) => indexesToCalculate.has(index));
  }, [calendarMonths, initialCalendarIndex, isCalendarTabActive, visibleCalendarMonthIds]);
  const { calendarDayStatusByKey, calendarMonthStatusSignatureById } = useMemo(() => {
    const store = calendarStatusStoreRef.current;
    if (store.tasksRef !== tasks) {
      store.tasksRef = tasks;
      store.dayStatusCache.clear();
    }
    if (!isCalendarTabActive) {
      return store.lastResult;
    }

    const dayStatusByKey = {};
    const monthStatusSignatureById = {};

    const resolveDayStatus = (day) => {
      const dateKey = getDateKey(day);
      const cached = store.dayStatusCache.get(dateKey);
      if (cached !== undefined) {
        dayStatusByKey[dateKey] = cached;
        return cached;
      }
      const dayTasks = tasks.filter((task) => shouldTaskAppearOnDate(task, day));
      const scoredTasks = dayTasks.filter(shouldCountTaskTowardsCompletion);
      const allCompleted =
        scoredTasks.length > 0 && scoredTasks.every((task) => isTaskDayCompleted(task, day));
      const status = allCompleted ? 'success' : 'pending';
      store.dayStatusCache.set(dateKey, status);
      dayStatusByKey[dateKey] = status;
      return status;
    };

    calendarStatusMonths.forEach((month) => {
      const signature = month.days
        .map((day) => {
          const status = resolveDayStatus(day);
          return `${getDateKey(day)}:${status}`;
        })
        .join('|');
      monthStatusSignatureById[month.monthId] = signature;
    });

    const result = {
      calendarDayStatusByKey: dayStatusByKey,
      calendarMonthStatusSignatureById: monthStatusSignatureById,
    };
    store.lastResult = result;
    return result;
  }, [calendarStatusMonths, isCalendarTabActive, tasks]);

  const reportTasks = useMemo(() => {
    if (!reportDate) return [];
    const dateKey = getDateKey(reportDate);

    return tasks
      .filter((task) => shouldTaskAppearOnDate(task, reportDate))
      .map((task) => getTaskForDate(task, dateKey))
      // Uma linha por ocorrência, igual à agenda: a matéria com aula de manhã e
      // de tarde aparece duas vezes, cada uma com a sua presença.
      .flatMap((task) => {
        const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
        const totalSubtasks = subtasks.length;
        const completedSubtasks = subtasks.filter((s) => getSubtaskCompletionStatus(s, dateKey)).length;

        return getTaskOccurrencesForDate(task, reportDate).map((occurrence) => ({
          ...task,
          time: occurrence.time,
          ...(occurrence.id ? { occurrenceId: occurrence.id } : {}),
          completed: getTaskCompletionStatus(task, getOccurrenceKey(dateKey, occurrence.id)),
          totalSubtasks,
          completedSubtasks,
        }));
      });
  }, [reportDate, tasks]);

  const appendHistoryEntry = useCallback((type, details = {}) => {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      timestamp: new Date().toISOString(),
      details,
    };
    setHistory((previous) => prependHistoryEntry(previous, entry));
    return entry.id;
  }, []);

  const preserveTaskTitlesInHistory = useCallback((tasksToPreserve) => {
    if (!tasksToPreserve?.length) {
      return;
    }
    setHistory((previous) =>
      backfillTaskTitlesInHistory(previous, tasksToPreserve)
    );
  }, []);

  const queueTaskDeletionUndo = useCallback((task, originalIndex, historyEntryId) => {
    if (taskDeleteUndoTimeoutRef.current) {
      clearTimeout(taskDeleteUndoTimeoutRef.current);
    }
    setPendingTaskDeletion({ task, originalIndex, historyEntryId });
    taskDeleteUndoTimeoutRef.current = setTimeout(() => {
      setPendingTaskDeletion((current) =>
        current?.historyEntryId === historyEntryId ? null : current
      );
      taskDeleteUndoTimeoutRef.current = null;
    }, TASK_DELETE_UNDO_DURATION_MS);
  }, []);

  useEffect(
    () => () => {
      if (taskDeleteUndoTimeoutRef.current) {
        clearTimeout(taskDeleteUndoTimeoutRef.current);
      }
      if (taskArchiveUndoTimeoutRef.current) {
        clearTimeout(taskArchiveUndoTimeoutRef.current);
      }
    },
    []
  );

  const handleOpenReport = useCallback((date) => {
    setReportDate(date);
  }, []);
  const handleOpenFeedDay = useCallback((dateKey) => {
    setReportDate(normalizeDateValue(dateKey));
  }, []);
  const handleSelectCalendarViewMode = useCallback((mode) => {
    if (mode === 'feed') {
      setHasMountedFeed(true);
    }
    setCalendarViewMode(mode);
  }, []);
  const handleOpenProfileTasks = useCallback(() => {
    setProfileTasksOpen(true);
  }, []);
  const handleCloseProfileTasks = useCallback(() => {
    setProfileTasksOpen(false);
    setActiveProfileTaskId(null);
  }, []);
  const handleDeleteProfileTasks = useCallback(
    (taskIds) => {
      const tasksToDelete = tasks.filter(
        (task) => taskIds.includes(task.id) && !task.profileLocked
      );
      preserveTaskTitlesInHistory(tasksToDelete);
      tasksToDelete.forEach((task) => {
        void cancelTaskReminders(task);
        appendHistoryEntry('task_deleted', createTaskHistoryDetails(task));
      });
      const deletedTaskIds = new Set(tasksToDelete.map((task) => task.id));
      setTasks((previous) =>
        previous.filter((task) => !deletedTaskIds.has(task.id))
      );
      setActiveProfileTaskId((current) => (deletedTaskIds.has(current) ? null : current));
    },
    [appendHistoryEntry, preserveTaskTitlesInHistory, tasks]
  );
  const handleDeleteProfileTask = useCallback(
    (taskId) => {
      const originalIndex = tasks.findIndex((task) => task.id === taskId);
      const task = tasks[originalIndex];
      if (!task || task.profileLocked) {
        return;
      }
      void cancelTaskReminders(task);
      preserveTaskTitlesInHistory([task]);
      setTasks((previous) => previous.filter((current) => current.id !== task.id));
      setActiveProfileTaskId((current) => (current === task.id ? null : current));
      const historyEntryId = appendHistoryEntry(
        'task_deleted',
        createTaskHistoryDetails(task)
      );
      queueTaskDeletionUndo(task, originalIndex, historyEntryId);
    },
    [appendHistoryEntry, preserveTaskTitlesInHistory, queueTaskDeletionUndo, tasks]
  );
  const handleToggleProfileTaskLock = useCallback((taskId) => {
    setTasks((previous) =>
      previous.map((task) =>
        task.id === taskId
          ? { ...task, profileLocked: !task.profileLocked }
          : task
      )
    );
  }, []);

  const loadMoreCalendarMonths = useCallback(() => {
    setCalendarMonths((previous) => {
      if (previous.length === 0) {
        return previous;
      }
      const lastMonth = previous[previous.length - 1].date;
      const nextId = previous.reduce((max, month) => Math.max(max, month.id), -1) + 1;
      const nextMonthDate = getMonthStart(addMonthsDateFns(lastMonth, 1));
      const exists = previous.some(({ date }) => getMonthId(date) === getMonthId(nextMonthDate));
      if (exists) {
        return previous;
      }
      return [...previous, buildCalendarMonthItem(nextId, nextMonthDate)];
    });
  }, []);

  // Assinatura dos humores por mês: só o mês cujo emoji mudou re-renderiza.
  const calendarMonthMoodSignatureById = useMemo(() => {
    const result = {};
    calendarStatusMonths.forEach((month) => {
      result[month.monthId] = month.days
        .map((day) => {
          const marker = getMoodMarker(dayMoods[getDateKey(day)], moodAppearance);
          const markerId = marker?.image ?? marker?.emoji;
          return markerId ? `${getDateKey(day)}:${markerId}` : null;
        })
        .filter(Boolean)
        .join('|');
    });
    return result;
  }, [calendarStatusMonths, dayMoods, moodAppearance]);

  const renderCalendarMonth = useCallback(
    ({ item }) => (
      <CalendarMonthItem
        item={item}
        dayStatusByKey={calendarDayStatusByKey}
        onDayPress={handleOpenReport}
        customImages={customMonthImages}
        language={language}
        monthStatusSignature={calendarMonthStatusSignatureById[item.monthId]}
        todayKey={todayKey}
        dayMoods={dayMoods}
        moodAppearance={moodAppearance}
        monthMoodSignature={calendarMonthMoodSignatureById[item.monthId]}
        animateImage={animatedCalendarMonthIds.has(item.monthId)}
        reduceMotion={prefersReducedMotion}
      />
    ),
    [
      animatedCalendarMonthIds,
      calendarDayStatusByKey,
      calendarMonthStatusSignatureById,
      calendarMonthMoodSignatureById,
      customMonthImages,
      dayMoods,
      handleOpenReport,
      language,
      moodAppearance,
      prefersReducedMotion,
      todayKey,
    ]
  );
  // Resolver o horário da ocorrência cria um objeto novo, e isso anularia o
  // `React.memo` dos cards a cada mudança em qualquer tarefa. O cache guarda a
  // versão já resolvida enquanto a tarefa e o dia continuarem os mesmos.
  const resolvedTaskTimeCacheRef = useRef(new WeakMap());
  const tasksForSelectedDate = useMemo(() => {
    const cache = resolvedTaskTimeCacheRef.current;
    const filtered = tasks
      .filter((task) => shouldTaskAppearOnDate(task, selectedDate))
      // Um dia que aparece em dois grupos de horário rende dois cards: a mesma
      // matéria das 07:20 e das 15:20 na segunda, cada um com sua presença.
      .flatMap((task) => {
        const cached = cache.get(task);
        if (cached && cached.dateKey === selectedDateKey) {
          return cached.value;
        }
        const datedTask = getTaskForDate(task, selectedDateKey);
        const value = getTaskOccurrencesForDate(datedTask, selectedDate).map((occurrence) => {
          // Sem grupos de horário nada muda: manter a mesma referência evita
          // recriar a lista inteira em tarefas comuns.
          if (!occurrence.id && occurrence.time === task.time) {
            return datedTask;
          }
          return occurrence.id
            ? { ...datedTask, time: occurrence.time, occurrenceId: occurrence.id }
            : { ...datedTask, time: occurrence.time };
        });
        cache.set(task, { dateKey: selectedDateKey, value });
        return value;
      });
    const getSortValue = (task) => {
      if (!task.time || !task.time.specified) {
        return Number.MAX_SAFE_INTEGER;
      }
      if (task.time.mode === 'period' && task.time.period) {
        return toMinutes(task.time.period.start);
      }
      if (task.time.point) {
        return toMinutes(task.time.point);
      }
      return Number.MAX_SAFE_INTEGER;
    };
    return filtered.slice().sort((a, b) => getSortValue(a) - getSortValue(b));
  }, [selectedDate, selectedDateKey, tasks]);
  const availableTagOptions = useMemo(() => {
    const seen = new Set();
    return tasks.reduce((options, task) => {
      const key = normalizeTaskTagKey(task);
      if (!key || seen.has(key)) {
        return options;
      }
      seen.add(key);
      options.push({
        key,
        label: getTaskTagDisplayLabel(task, t.taskDisplay.tags) ?? t.taskDetails.tag,
      });
      return options;
    }, []);
  }, [t.taskDisplay.tags, tasks]);
  const tagOptions = useMemo(() => {
    const seen = new Set();
    return tasksForSelectedDate.reduce((options, task) => {
      const key = normalizeTaskTagKey(task);
      if (!key || seen.has(key)) {
        return options;
      }
      seen.add(key);
      options.push({
        key,
        label: getTaskTagDisplayLabel(task, t.taskDisplay.tags) ?? t.taskDetails.tag,
      });
      return options;
    }, []);
  }, [t.taskDisplay.tags, tasksForSelectedDate]);
  useEffect(() => {
    if (
      selectedTagFilter !== 'all' &&
      availableTagOptions.length > 0 &&
      !availableTagOptions.some((option) => option.key === selectedTagFilter)
    ) {
      setSelectedTagFilter('all');
      updateUserSettings({ selectedTagFilter: 'all' });
    }
  }, [availableTagOptions, selectedTagFilter, updateUserSettings]);
  const visibleTasks = useMemo(() => {
    if (selectedTagFilter === 'all') {
      return tasksForSelectedDate;
    }
    return tasksForSelectedDate.filter((task) => normalizeTaskTagKey(task) === selectedTagFilter);
  }, [selectedTagFilter, tasksForSelectedDate]);
  // Preserva a identidade das tasks que não mudaram. Sem esse cache, o spread
  // recriava todos os objetos a cada conclusão e anulava o React.memo dos cards.
  const visibleTaskStateCacheRef = useRef(new WeakMap());
  const visibleTasksForSelectedDay = useMemo(
    () =>
      visibleTasks.map((task) => {
        // Risca e move lembretes encerrados para baixo sem registrar falta/conclusão.
        const completed = getTaskCompletionStatus(task, getTaskOccurrenceKey(task, selectedDateKey))
          || isReminderTimeElapsed(task, selectedDateKey, currentTime);
        const cached = visibleTaskStateCacheRef.current.get(task);
        if (
          cached &&
          cached.dateKey === selectedDateKey &&
          cached.completed === completed
        ) {
          return cached.value;
        }
        const value = { ...task, completed };
        visibleTaskStateCacheRef.current.set(task, {
          dateKey: selectedDateKey,
          completed,
          value,
        });
        return value;
      }),
    [currentTime, selectedDateKey, visibleTasks]
  );
  const getTaskTranslateY = useCallback(
    (taskId) => {
      if (!taskAnimationsRef.current.has(taskId)) {
        taskAnimationsRef.current.set(taskId, new Animated.Value(0));
      }
      return taskAnimationsRef.current.get(taskId);
    },
    []
  );
  // FLIP antecipado. O onLayout chega DEPOIS de a posição nova já ter sido
  // pintada, e com o JS ocupado esse intervalo vira um quadro visível: o card
  // aparece lá embaixo, volta e só então anima. Como as alturas e posições da
  // ordem anterior já são conhecidas, a posição nova de cada card é prevista
  // aqui, no mesmo render em que a ordem muda, e o deslocamento de volta é
  // aplicado antes do commit. O onLayout depois só confirma e dispara.
  const lastTaskOrderRef = useRef(null);
  const prepareTaskReorderOffsets = useCallback(
    (order) => {
      const positions = taskPositionsRef.current;
      if (USE_LAYOUT_ANIMATION_FOR_REORDER) {
        // Só uma troca de lugar entre os mesmos cards (nada entrando ou
        // saindo) pede a animação de layout; assim a criação de views novas
        // não ganha fade nem deslize.
        const previousOrder = lastTaskOrderRef.current;
        lastTaskOrderRef.current = order;
        if (
          activeTab === 'today' &&
          !prefersReducedMotion &&
          previousOrder &&
          previousOrder.length === order.length &&
          previousOrder.join(':') !== order.join(':') &&
          order.every((key) => previousOrder.includes(key))
        ) {
          LayoutAnimation.configureNext(TODAY_TASK_REORDER_LAYOUT_ANIMATION);
        }
        return;
      }
      if (
        activeTab !== 'today' ||
        prefersReducedMotion ||
        order.length < 2 ||
        order.some((key) => !positions.has(key))
      ) {
        return;
      }
      const previous = order.map((key) => positions.get(key)).sort((a, b) => a.index - b.index);
      const gap = previous[1].y - (previous[0].y + previous[0].height);
      let nextY = previous[0].y;
      order.forEach((key, index) => {
        const position = positions.get(key);
        if (position.index !== index) {
          const predictedY = nextY;
          // Um `setValue` no nó antigo viaja pela fila do Animated, separado
          // do commit que muda o layout — e perde a corrida às vezes. Um nó
          // NOVO, nascido já com o deslocamento, entra como prop estática do
          // próprio commit: layout novo e deslocamento são a mesma mutação,
          // então não existe quadro com um sem o outro. Com animação em curso
          // a posição visual só a thread nativa sabe; o último valor aplicado
          // é a melhor aproximação, e o onLayout corrige o resto.
          const inFlight = taskReorderAnimationsRef.current.get(key);
          if (inFlight) {
            inFlight.stop();
            taskReorderAnimationsRef.current.delete(key);
          }
          const offset = position.y + (taskKnownOffsetsRef.current.get(key) ?? 0) - predictedY;
          taskAnimationsRef.current.set(key, new Animated.Value(offset));
          taskKnownOffsetsRef.current.set(key, offset);
          positions.set(key, { ...position, y: predictedY, index });
          taskPreparedReorderRef.current.add(key);
        }
        nextY += position.height + gap;
      });
    },
    [activeTab, getTaskTranslateY, prefersReducedMotion]
  );
  // Card concluído há menos de COMPLETED_CARD_HOLD_MS continua ordenado como
  // pendente. A decisão é tomada DENTRO da ordenação, no mesmo render em que a
  // conclusão chega: decidir num efeito deixava um quadro com o card lá no fim
  // antes de voltar — o engasgo que aparecia ao tocar no check.
  const settlingRef = useRef({ dateKey: null, completed: new Map(), timers: new Map() });
  const [settlingTick, setSettlingTick] = useState(0);
  useEffect(() => () => settlingRef.current.timers.forEach((timer) => clearTimeout(timer)), []);
  const sortedVisibleTasksForSelectedDay = useMemo(() => {
    const settling = settlingRef.current;
    if (settling.dateKey !== selectedDateKey) {
      settling.dateKey = selectedDateKey;
      settling.completed = new Map();
      settling.timers.forEach((timer) => clearTimeout(timer));
      settling.timers.clear();
    }
    const incomplete = [];
    const completed = [];

    visibleTasksForSelectedDay.forEach((task) => {
      const key = getTaskListKey(task);
      const wasCompleted = settling.completed.get(key);
      settling.completed.set(key, Boolean(task.completed));
      if (task.completed && wasCompleted === false && !settling.timers.has(key)) {
        settling.timers.set(key, setTimeout(() => {
          settling.timers.delete(key);
          setSettlingTick((tick) => tick + 1);
        }, COMPLETED_CARD_HOLD_MS));
      } else if (!task.completed && settling.timers.has(key)) {
        clearTimeout(settling.timers.get(key));
        settling.timers.delete(key);
      }
      if (task.completed && !settling.timers.has(key)) {
        completed.push(task);
      } else {
        incomplete.push(task);
      }
    });

    const sorted = [...incomplete, ...completed];
    if (todayMode === 'all') prepareTaskReorderOffsets(sorted.map((task) => getTaskListKey(task)));
    return sorted;
    // settlingTick só força a reordenação quando uma espera termina.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepareTaskReorderOffsets, selectedDateKey, settlingTick, visibleTasksForSelectedDay, todayMode]);
  const resetTaskReorderAnimation = useCallback((taskId) => {
    const nextGeneration = (taskReorderGenerationsRef.current.get(taskId) ?? 0) + 1;
    taskReorderGenerationsRef.current.set(taskId, nextGeneration);
    taskReorderAnimationsRef.current.get(taskId)?.stop();
    taskReorderAnimationsRef.current.delete(taskId);
    const translateY = taskAnimationsRef.current.get(taskId);
    if (translateY) {
      translateY.stopAnimation();
      translateY.setValue(0);
    }
    taskKnownOffsetsRef.current.set(taskId, 0);
  }, []);
  const handleTaskLayout = useCallback(
    (taskId, index, event) => {
      const { height, y } = event.nativeEvent.layout;
      const previousPosition = taskPositionsRef.current.get(taskId);
      taskPositionsRef.current.set(taskId, { height, index, y });
      const wasPrepared = taskPreparedReorderRef.current.delete(taskId);

      if (
        USE_LAYOUT_ANIMATION_FOR_REORDER ||
        activeTab !== 'today' ||
        prefersReducedMotion ||
        !previousPosition ||
        // Card preparado já carrega o deslocamento: a posição prevista pode
        // bater exatamente com a real, e mesmo assim a animação precisa tocar.
        (!wasPrepared &&
          // Expandir o painel quantum muda altura e posicao, mas nao a ordem.
          // Deixar o layout seguir naturalmente evita uma segunda animacao FLIP
          // disputando cada frame com a abertura/recolhimento do card.
          (previousPosition.index === index ||
            (previousPosition.y === y && previousPosition.height === height)))
      ) {
        return;
      }

      const translateY = getTaskTranslateY(taskId);
      const generation = (taskReorderGenerationsRef.current.get(taskId) ?? 0) + 1;
      taskReorderGenerationsRef.current.set(taskId, generation);
      const inFlight = taskReorderAnimationsRef.current.get(taskId);
      taskReorderAnimationsRef.current.delete(taskId);

      const startFrom = (currentOffset) => {
        if (taskReorderGenerationsRef.current.get(taskId) !== generation) {
          return;
        }
        const nextOffset = getInterruptedTaskReorderOffset({
          previousY: previousPosition.y,
          currentOffset,
          nextY: y,
        });
        if (Math.abs(nextOffset) < 0.5) {
          translateY.setValue(0);
          taskKnownOffsetsRef.current.set(taskId, 0);
          return;
        }

        translateY.setValue(nextOffset);
        taskKnownOffsetsRef.current.set(taskId, nextOffset);
        const animation = Animated.timing(translateY, {
          toValue: 0,
          duration: TODAY_TASK_REORDER_MS,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        });
        taskReorderAnimationsRef.current.set(taskId, animation);
        animation.start(() => {
          if (taskReorderGenerationsRef.current.get(taskId) !== generation) {
            return;
          }
          taskReorderAnimationsRef.current.delete(taskId);
          translateY.setValue(0);
          taskKnownOffsetsRef.current.set(taskId, 0);
        });
      };

      if (inFlight) {
        // Com animação em curso, só a thread nativa sabe a posição visual:
        // um segundo toque continua de lá, sem salto.
        inFlight.stop();
        translateY.stopAnimation(startFrom);
      } else {
        startFrom(taskKnownOffsetsRef.current.get(taskId) ?? 0);
      }
    },
    [activeTab, getTaskTranslateY, prefersReducedMotion]
  );
  // Cache de identidade: tasks não alteradas devolvem o MESMO objeto de stats
  // entre renders, permitindo que o React.memo dos cards pule o re-render.
  const taskStatsCacheRef = useRef(new WeakMap());
  const visibleTasksWithStats = useMemo(
    () =>
      sortedVisibleTasksForSelectedDay.map((task) => {
        const cached = taskStatsCacheRef.current.get(task);
        if (cached && cached.dateKey === selectedDateKey) {
          return cached.value;
        }
        const totalSubtasks = Array.isArray(task.subtasks) ? task.subtasks.length : 0;
        const completedSubtasks = Array.isArray(task.subtasks)
          ? task.subtasks.filter((item) => getSubtaskCompletionStatus(item, selectedDateKey)).length
          : 0;

        const value = {
          ...task,
          totalSubtasks,
          completedSubtasks,
          backgroundColor: lightenColor(task.color, 0.75),
          borderColor: darkenColor(task.color),
        };
        taskStatsCacheRef.current.set(task, { dateKey: selectedDateKey, value });
        return value;
      }),
    [selectedDateKey, sortedVisibleTasksForSelectedDay]
  );
  const compactCards = userSettings.compactCards !== false;
  const { visibleKeys, onViewableItemsChanged } = useVisibleCards();
  const focusPriority = userSettings.focusPriority;
  const priorityId = focusPriorityForDate(focusPriority, selectedDateKey);
  const todayRows = useMemo(
    () => selectTodayRows(visibleTasksWithStats, todayMode, priorityId),
    [todayMode, visibleTasksWithStats, priorityId]
  );
  const visibleTaskOrder = useMemo(
    () => todayRows.map(getTaskListKey),
    [todayRows]
  );
  const visibleTaskOrderKey = visibleTaskOrder.join(':');
  const visibleTaskOrderContext = `${selectedDateKey}:${selectedTagFilter}:${todayMode}:${compactCards}`;

  useLayoutEffect(() => {
    const contextChanged = taskPositionContextRef.current !== visibleTaskOrderContext;
    const visibleIds = new Set(visibleTaskOrder);
    if (activeTab !== 'today' || prefersReducedMotion || contextChanged) {
      taskPositionsRef.current.clear();
      taskPreparedReorderRef.current.clear();
      taskAnimationsRef.current.forEach((_, taskId) => resetTaskReorderAnimation(taskId));
      taskPositionContextRef.current =
        activeTab === 'today' ? visibleTaskOrderContext : null;
      return;
    }

    Array.from(taskPositionsRef.current.keys()).forEach((taskId) => {
      if (!visibleIds.has(taskId)) {
        taskPositionsRef.current.delete(taskId);
        resetTaskReorderAnimation(taskId);
      }
    });
  }, [
    activeTab,
    prefersReducedMotion,
    resetTaskReorderAnimation,
    visibleTaskOrderContext,
    visibleTaskOrderKey,
    visibleTaskOrder,
  ]);
  const profileTasks = useMemo(() => {
    const getSortDate = (task) => {
      const normalized = normalizeDateValue(task.date ?? task.dateKey);
      return normalized ? normalized.getTime() : Number.MAX_SAFE_INTEGER;
    };
    const getSortTime = (task) => {
      const configurations =
        Array.isArray(task.time?.groups) && task.time.groups.length >= 2
          ? task.time.groups
          : [task.time];
      return configurations.reduce((earliest, time) => {
        if (!time?.specified) {
          return earliest;
        }
        const value =
          time.mode === 'period' && time.period
            ? toMinutes(time.period.start)
            : time.point
            ? toMinutes(time.point)
            : Number.MAX_SAFE_INTEGER;
        return Math.min(earliest, value);
      }, Number.MAX_SAFE_INTEGER);
    };
    return tasks
      .slice()
      .sort((a, b) => getSortDate(a) - getSortDate(b) || getSortTime(a) - getSortTime(b));
  }, [tasks]);
  const scorableTasksForSelectedDate = useMemo(
    () => tasksForSelectedDate.filter(shouldCountTaskTowardsCompletion),
    [tasksForSelectedDate]
  );
  // A lista já vem expandida em ocorrências, então a matéria com duas aulas
  // conta como duas no "x de y" — e cada uma é lida na sua própria chave.
  const allTasksCompletedForSelectedDay =
    scorableTasksForSelectedDate.length > 0 &&
    scorableTasksForSelectedDate.every((task) =>
      getTaskCompletionStatus(task, getTaskOccurrenceKey(task, selectedDateKey))
    );
  const completedTaskCount = useMemo(
    () =>
      scorableTasksForSelectedDate.filter((task) =>
        getTaskCompletionStatus(task, getTaskOccurrenceKey(task, selectedDateKey))
      ).length,
    [scorableTasksForSelectedDate, selectedDateKey]
  );
  const [showConfetti, setShowConfetti] = useState(false);
  const [confettiKey, setConfettiKey] = useState(0);
  const previousCompletionRef = useRef(false);
  const handleConfettiComplete = useCallback(() => {
    setShowConfetti(false);
  }, []);

  useEffect(() => {
    const wasComplete = previousCompletionRef.current;
    const actionDateKey = pendingCompletionActionDateRef.current;
    previousCompletionRef.current = allTasksCompletedForSelectedDay;
    pendingCompletionActionDateRef.current = null;

    if (
      !shouldTriggerCompletionCelebration({
        isHydrated,
        wasComplete,
        isComplete: allTasksCompletedForSelectedDay,
        actionDateKey,
        selectedDateKey,
      })
    ) {
      return undefined;
    }

    void triggerSuccessFeedback();
    if (prefersReducedMotion) {
      return undefined;
    }

    // Adia a montagem do confete p/ depois do frame da conclusão (re-render da
    // lista + animação do card); montar tudo junto causava uma travada leve.
    const timeoutId = setTimeout(() => {
      setConfettiKey((previous) => previous + 1);
      setShowConfetti(true);
    }, 150);
    return () => clearTimeout(timeoutId);
  }, [
    allTasksCompletedForSelectedDay,
    isHydrated,
    prefersReducedMotion,
    selectedDateKey,
    tasks,
  ]);

  useEffect(() => {
    let isMounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((isEnabled) => {
        if (isMounted) {
          setPrefersReducedMotion(isEnabled);
        }
      })
      .catch(() => undefined);

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setPrefersReducedMotion
    );

    return () => {
      isMounted = false;
      subscription?.remove();
    };
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      setShowConfetti(false);
    }
  }, [prefersReducedMotion]);
  const requestNotesUnlock = useCallback(async (reveal = true) => {
    if (notesAuthenticationPendingRef.current) return false;
    const generation = notesPrivacyGenerationRef.current;
    notesAuthenticationPendingRef.current = true;
    const result = await authenticateDiaryAccess({ ...t.diaryPrivacy,
      promptTitle: t.notes.unlockPrompt, promptSubtitle: t.notes.lockedNote, promptDescription: '',
    });
    notesAuthenticationPendingRef.current = false;
    if (!result.success) {
      if (result.reason === 'not_configured') Alert.alert(t.diaryPrivacy.notConfiguredTitle, t.diaryPrivacy.notConfiguredMessage);
      else if (result.reason === 'unavailable') Alert.alert(t.diaryPrivacy.unavailableTitle, t.diaryPrivacy.unavailableMessage);
      return false;
    }
    if (generation !== notesPrivacyGenerationRef.current) return false;
    if (reveal) setNotesUnlocked(true);
    return true;
  }, [t.diaryPrivacy, t.notes.lockedNote, t.notes.unlockPrompt]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        // Android may background the app while showing its device PIN screen.
        if (!notesAuthenticationPendingRef.current) notesPrivacyGenerationRef.current += 1;
        setNotesUnlocked(false);
      }
    });
    return () => subscription.remove();
  }, []);

  const handleToggleNoteProtection = useCallback(async (note, scope, enabled) => {
    if (!isHydrated || loadFailuresRef.current.settings) {
      Alert.alert(t.dataProtection.loadErrorTitle, t.dataProtection.loadErrorMessage);
      return false;
    }
    if (!(await requestNotesUnlock(false))) return false;
    setUserSettings((current) => setNoteProtection(current, note, scope, enabled));
    setNotesUnlocked(false);
    return true;
  }, [isHydrated, requestNotesUnlock, t.dataProtection]);

  const notesForFeed = useMemo(() => {
    const taskById = new Map(tasks.map((task) => [`${task.id}`, task]));
    return notes.map((note) => {
      const task = note.source === 'task' ? taskById.get(`${note.taskId}`) : null;
      const displayNote = protectNoteForDisplay(note, userSettings, notesUnlocked, t.notes.lockedNote);
      return task
        ? {
            ...displayNote,
            taskTitle: task.title,
            taskImage: task.customImage ?? null,
            taskEmoji: task.emoji ?? null,
            taskColor: task.color ?? null,
          }
        : displayNote;
    });
  }, [notes, notesUnlocked, tasks, t.notes.lockedNote, userSettings]);
  const activeTask = useMemo(
    () => tasks.find((task) => task.id === activeTaskId) ?? null,
    [activeTaskId, tasks]
  );
  const activeProfileTask = useMemo(
    () => tasks.find((task) => task.id === activeProfileTaskId) ?? null,
    [activeProfileTaskId, tasks]
  );
  const profileFilterTask = useMemo(
    () => tasks.find((task) => task.id === profileFilterId) ?? null,
    [profileFilterId, tasks]
  );
  // Ativas x arquivadas alimentam as abas de "Suas tarefas" e o sheet de filtro.
  const { profileActiveTasks, profileArchivedTasks } = useMemo(() => {
    const active = [];
    const archived = [];
    tasks.forEach((task) => {
      (isTaskInactive(task, todayKey) ? archived : active).push(task);
    });
    return { profileActiveTasks: active, profileArchivedTasks: archived };
  }, [tasks, todayKey]);
  // Chips do gráfico: Geral + hábitos ativos fixados (📌) + "⋯" abre o sheet.
  // Hábito filtrado mas não fixado ganha chip temporário para a seleção ficar visível.
  const profileFilterItems = useMemo(() => {
    const chips = profileActiveTasks.filter((task) => task.profilePinned);
    if (
      profileFilterTask &&
      !chips.some((task) => task.id === profileFilterTask.id)
    ) {
      chips.unshift(profileFilterTask);
    }
    return [PROFILE_OVERALL_FILTER_ITEM, ...chips, PROFILE_FILTER_MORE_ITEM];
  }, [profileActiveTasks, profileFilterTask]);
  // Com um hábito filtrado, as stats passam a ser dele: dias desde a criação,
  // total de conclusões e sequências do próprio hábito.
  const profileStats = useMemo(
    () =>
      measureSynchronous(
        'profile.stats',
        () =>
          calculateProfileStats({
            tasks,
            history,
            selectedTask: profileFilterTask,
            today,
          }),
        (result) => ({
          taskCount: tasks.length,
          historyCount: history.length,
          filtered: Boolean(profileFilterTask),
          evaluatedDays: result.evaluatedDays,
          rangeLimited: result.isStreakRangeLimited,
        })
      ),
    [history, profileFilterTask, tasks, today]
  );
  // Faixa de humor dos últimos 7 dias exibida no Profile.
  const weekMoodDays = useMemo(() => {
    const initials = getWeekdayInitials(language);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today);
      date.setDate(today.getDate() - (6 - index));
      const key = getDateKey(date);
      const marker = getMoodMarker(dayMoods[key], moodAppearance);
      return {
        key,
        label: initials[date.getDay()],
        emoji: marker?.emoji ?? null,
        image: marker?.image ?? null,
        isToday: key === todayKey,
      };
    });
  }, [dayMoods, language, moodAppearance, today, todayKey]);
  const totalDaysUnit = profileStats.totalDays === 1 ? t.profile.day : t.profile.days;
  const habitsUnit = t.profile.habits;
  const currentStreakUnit = profileStats.currentStreak === 1 ? t.profile.day : t.profile.days;
  const bestStreakUnit = profileStats.bestStreak === 1 ? t.profile.day : t.profile.days;
  const activeTaskForSelectedDate = useMemo(
    () => {
      if (!activeTask) {
        return null;
      }
      const datedTask = getTaskForDate(activeTask, selectedDateKey);
      const noteForDay = notesForFeed.find(
        (note) =>
          note.source === 'task' &&
          `${note.taskId}` === `${activeTask.id}` &&
          note.dateKey === selectedDateKey
      );
      return {
            ...datedTask,
            note: noteForDay ?? null,
            time: getTaskTimeForDate(activeTask, selectedDate),
            completed: isTaskDayCompleted(activeTask, selectedDate),
            subtasks: Array.isArray(datedTask.subtasks)
              ? datedTask.subtasks.map((subtask) => ({
                  ...subtask,
                  completed: getSubtaskCompletionStatus(subtask, selectedDateKey),
                }))
              : datedTask.subtasks,
          };
    },
    [activeTask, notesForFeed, selectedDate, selectedDateKey]
  );

  // Ajuste direto do progresso quantum: amount é segundos (timer) ou unidades
  // (count). Chamado pelo stepper inline do card — sem modal, a água/contador
  // reage na hora.
  const applyQuantumDelta = useCallback(
    (taskId, direction, amount, occurrenceKey = null) => {
      const deltaAmount = Math.round(amount);
      if (!taskId || !deltaAmount || deltaAmount <= 0) {
        return;
      }
      const dateKey = selectedDateKey;
      const targetTask = getTaskForDate(tasksRef.current?.find((task) => task.id === taskId), dateKey);
      const baseDateKey =
        dateKey ??
        targetTask?.dateKey ??
        (targetTask?.date ? getDateKey(targetTask.date) : null);
      // A data continua guiando o confete; o progresso e a conclusao passam a
      // ser indexados pela ocorrencia, para duas sessoes do mesmo dia nao
      // dividirem o mesmo contador.
      const resolvedOccurrenceKey = occurrenceKey ?? baseDateKey;
      const isTimer = targetTask?.quantum?.mode === 'timer';
      const currentValue = isTimer
        ? targetTask?.quantum?.progressByDate?.[resolvedOccurrenceKey]?.doneSeconds ?? 0
        : targetTask?.quantum?.progressByDate?.[resolvedOccurrenceKey]?.doneCount ?? 0;
      const limitValue = isTimer
        ? getTimerTotalSeconds(targetTask?.quantum?.timer)
        : targetTask?.quantum?.count?.value ?? 0;
      pendingCompletionActionDateRef.current = willProgressReachCompletion({
        currentValue,
        limitValue,
        direction,
        amount: deltaAmount,
      })
        ? baseDateKey
        : null;

      setTasks((previous) =>
        previous.map((task) => {
          if (task.id !== taskId) {
            return task;
          }
          return updateTaskForDate(task, dateKey, (task) => {
          if (task.quantum?.mode === 'timer') {
            const deltaSeconds = deltaAmount;
            const limitSeconds = getTimerTotalSeconds(task.quantum?.timer);
            if (!limitSeconds) {
              return task;
            }
            const occurrenceIndexKey =
              occurrenceKey ?? dateKey ?? task.dateKey ?? (task.date ? getDateKey(task.date) : null);
            if (!occurrenceIndexKey) {
              return task;
            }
            const progressByDate = {
              ...(task.quantum?.progressByDate ?? {}),
            };
            const currentEntry = progressByDate[occurrenceIndexKey] ?? {};
            const currentSeconds = currentEntry?.doneSeconds ?? 0;
            const nextSeconds = clampValue(
              currentSeconds + direction * deltaSeconds,
              0,
              limitSeconds
            );
            const completedDates = { ...(task.completedDates ?? {}) };
            if (occurrenceIndexKey) {
              if (nextSeconds === limitSeconds) {
                completedDates[occurrenceIndexKey] = true;
              } else {
                delete completedDates[occurrenceIndexKey];
              }
            }
            return {
              ...task,
              completedDates,
              quantum: {
                ...task.quantum,
                progressByDate: {
                  ...progressByDate,
                  [occurrenceIndexKey]: {
                    ...currentEntry,
                    doneSeconds: nextSeconds,
                  },
                },
                doneSeconds: nextSeconds,
                lastAdjustTimerSeconds: deltaSeconds,
                wavePulse: Date.now(),
              },
            };
          }
          const deltaCount = deltaAmount;
          const limitCount = task.quantum?.count?.value ?? 0;
          if (!limitCount) {
            return task;
          }
          const occurrenceIndexKey =
            occurrenceKey ?? dateKey ?? task.dateKey ?? (task.date ? getDateKey(task.date) : null);
          if (!occurrenceIndexKey) {
            return task;
          }
          const progressByDate = {
            ...(task.quantum?.progressByDate ?? {}),
          };
          const currentEntry = progressByDate[occurrenceIndexKey] ?? {};
          const currentCount = currentEntry?.doneCount ?? 0;
          const nextCount = clampValue(
            currentCount + direction * deltaCount,
            0,
            limitCount
          );
          const completedDates = { ...(task.completedDates ?? {}) };
          if (occurrenceIndexKey) {
            if (nextCount === limitCount) {
              completedDates[occurrenceIndexKey] = true;
            } else {
              delete completedDates[occurrenceIndexKey];
            }
          }
          return {
            ...task,
            completedDates,
            quantum: {
              ...task.quantum,
              progressByDate: {
                ...progressByDate,
                [occurrenceIndexKey]: {
                  ...currentEntry,
                  doneCount: nextCount,
                },
              },
              doneCount: nextCount,
              lastAdjustCount: deltaCount,
              wavePulse: Date.now(),
            },
          };
          });
        })
      );
    },
    [selectedDateKey]
  );
  const lastToggleRef = useRef(0);
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const actionsScale = useRef(new Animated.Value(0.85)).current;
  const actionsOpacity = useRef(new Animated.Value(0)).current;
  const actionsTranslateY = useRef(new Animated.Value(12)).current;
  const calendarListRef = useRef(null);
  const calendarScrollRetryTimerRef = useRef(null);
  const calendarScrollRetryIndexRef = useRef(null);
  const handleCalendarScrollToIndexFailed = useCallback(({ index, averageItemLength }) => {
    if (!Number.isInteger(index) || index < 0 || calendarScrollRetryIndexRef.current === index) {
      return;
    }

    calendarScrollRetryIndexRef.current = index;
    const cachedOffset = monthLayoutsRef.current[index]?.offset;
    const estimatedOffset = Number.isFinite(cachedOffset)
      ? cachedOffset
      : Math.max(0, (averageItemLength || 0) * index);
    calendarListRef.current?.scrollToOffset({ offset: estimatedOffset, animated: false });

    if (calendarScrollRetryTimerRef.current) {
      clearTimeout(calendarScrollRetryTimerRef.current);
    }
    calendarScrollRetryTimerRef.current = setTimeout(() => {
      calendarListRef.current?.scrollToIndex({ index, animated: false });
      calendarScrollRetryIndexRef.current = null;
      calendarScrollRetryTimerRef.current = null;
    }, 100);
  }, []);
  useEffect(
    () => () => {
      if (calendarScrollRetryTimerRef.current) {
        clearTimeout(calendarScrollRetryTimerRef.current);
      }
    },
    []
  );
  // A lista precisa montar VISÍVEL. Dentro de um display:none ela nunca recebe
  // tamanho de conteúdo, e o salto do initialScrollIndex é limitado em 0 pelo
  // ScrollView: a lista fica no topo mostrando o espaçador vazio, com as células
  // do mês atual desenhadas milhares de pixels abaixo. O React Native tenta esse
  // salto uma única vez por instância, então a chance é perdida de vez.
  useEffect(() => {
    if (!isCalendarTabActive) {
      setHasShownCalendarList(false);
      return;
    }
    if (calendarViewMode === 'calendar') {
      setHasShownCalendarList(true);
    }
  }, [calendarViewMode, isCalendarTabActive]);
  // A faixa do topo mostra o mês que está fisicamente sob ela: o mês cujo bloco
  // contém o offset atual de scroll. A viewability (50% visível) trocava de mês
  // cedo demais — a faixa dizia "julho" com as últimas semanas de junho na tela.
  const visibleCalendarMonthIdRef = useRef(getMonthId(new Date()));
  const handleCalendarScroll = useCallback(
    (event) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      const layouts = monthLayoutsRef.current;
      let index = 0;
      for (let i = 0; i < layouts.length; i += 1) {
        if (layouts[i].offset <= offsetY + 1) {
          index = i;
        } else {
          break;
        }
      }
      const month = calendarMonths[index];
      if (month && visibleCalendarMonthIdRef.current !== month.monthId) {
        visibleCalendarMonthIdRef.current = month.monthId;
        setVisibleCalendarMonthIds(new Set([month.monthId]));
        setVisibleCalendarDate(month.date);
      }
    },
    [calendarMonths]
  );
  const emptyStateIconSize = isCompact ? 98 : 112;
  const normalizeStoredTasks = useCallback((storedTasks) => {
    const normalizeCompletedDates = (value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return {};
      }
      return value;
    };

    return migrateImportedTemplateTasks(storedTasks).filter(Boolean).map((task) => {
      const baseDateKey = task.dateKey ?? (task.date ? getDateKey(task.date) : null);
      const completedDates = { ...normalizeCompletedDates(task.completedDates) };

      if (task.completed && baseDateKey && !completedDates[baseDateKey]) {
        completedDates[baseDateKey] = true;
      }

      const normalizedQuantum = task.quantum
        ? (() => {
            const progressByDate =
              task.quantum.progressByDate &&
              typeof task.quantum.progressByDate === 'object' &&
              !Array.isArray(task.quantum.progressByDate)
                ? { ...task.quantum.progressByDate }
                : {};
            if (baseDateKey && Object.keys(progressByDate).length === 0) {
              const legacyDoneSeconds = task.quantum.doneSeconds;
              const legacyDoneCount = task.quantum.doneCount;
              if (
                typeof legacyDoneSeconds === 'number' ||
                typeof legacyDoneCount === 'number'
              ) {
                progressByDate[baseDateKey] = {
                  ...progressByDate[baseDateKey],
                  doneSeconds: typeof legacyDoneSeconds === 'number' ? legacyDoneSeconds : 0,
                  doneCount: typeof legacyDoneCount === 'number' ? legacyDoneCount : 0,
                };
              }
            }
            return {
              ...task.quantum,
              animation: task.quantum.animation === 'defaut'
                ? 'default'
                : task.quantum.animation,
              progressByDate,
            };
          })()
        : task.quantum;

      const reconciledQuantumState = task.type === 'quantum' && !task.definitionHistory?.length
        ? reconcileQuantumCompletionState(normalizedQuantum, completedDates)
        : { quantum: normalizedQuantum, completedDates };

      const normalizedSubtasks = Array.isArray(task.subtasks)
        ? task.subtasks.map((subtask) => {
            const subtaskCompletedDates = {
              ...normalizeCompletedDates(subtask.completedDates),
            };
            if (subtask.completed && baseDateKey && !subtaskCompletedDates[baseDateKey]) {
              subtaskCompletedDates[baseDateKey] = true;
            }
            const { completed, ...restSubtask } = subtask;
            return {
              ...restSubtask,
              completedDates: subtaskCompletedDates,
            };
          })
        : task.subtasks;

      // `periodGoal` pertence ao recurso removido; omiti-lo também migra dados antigos.
      const { completed, periodGoal: _removedPeriodGoal, ...restTask } = task;
      const notificationIds = getTaskNotificationIds(task);

      // `withScheduleMirror` migra a tarefa legada (sem `schedule`) para uma
      // única versão valendo desde o início — comportamento idêntico ao de
      // antes — e mantém `repeat`/`time` em sincronia com a versão atual.
      return withScheduleMirror({
        ...restTask,
        dateKey: baseDateKey,
        completedDates: reconciledQuantumState.completedDates,
        subtasks: normalizedSubtasks,
        repeat: normalizeRepeatConfig(task.repeat),
        quantum: reconciledQuantumState.quantum,
        notificationIds,
        notificationId: notificationIds[0] ?? null,
        notificationScheduleMode:
          task.notificationScheduleMode === 'recurring' ||
          task.notificationScheduleMode === 'queued'
            ? task.notificationScheduleMode
            : null,
      });
    });
  }, []);

  useEffect(() => {
    let isMounted = true;
    const hydrateFromStorage = async () => {
      try {
        const [
          loadedTasks,
          storedSettings,
          storedHistory,
          loadedImages,
          storedMoods,
          storedAppearance,
          storedNotes,
        ] = await Promise.all([
          loadTasks(),
          loadUserSettings(),
          loadHistory(),
          loadMonthImages(),
          loadDayMoods(),
          loadMoodAppearance(),
          loadNotes(),
        ]);

        let storedTasks = loadedTasks;
        let storedImages = loadedImages;
        if (Platform.OS !== 'web') {
          const migrated = await migrateCachedImages(loadedTasks, loadedImages);
          storedTasks = migrated.tasks;
          storedImages = migrated.images;

          if (Array.isArray(storedTasks) && storedImages !== undefined) {
            void cleanupOrphanImageFiles(
              storedTasks,
              storedImages,
              storedMoods,
              storedAppearance,
              storedNotes
            );
          }
        }

        // Migração: aliases antigos eram equivalentes ao tipo padrão atual.
        if (Array.isArray(storedTasks)) {
          storedTasks = storedTasks.map((task) =>
            task?.type === 'list' || task?.type === 'normal'
              ? { ...task, type: 'default' }
              : task
          );
        }

        if (!isMounted) {
          return;
        }

        const storageLoadFailures = {
          tasks: storedTasks === undefined,
          settings: storedSettings === undefined,
          history: storedHistory === undefined,
          images: storedImages === undefined,
          moods: storedMoods === undefined,
          appearance: storedAppearance === undefined,
          notes: storedNotes === undefined,
        };
        loadFailuresRef.current = storageLoadFailures;

        if (
          Object.values(storageLoadFailures).some(Boolean) &&
          !storageProtectionAlertShownRef.current
        ) {
          storageProtectionAlertShownRef.current = true;
          const alertLanguage = storedSettings?.language ?? DEFAULT_USER_SETTINGS.language;
          const alertText = translations[alertLanguage] ?? translations.en;
          Alert.alert(
            alertText.dataProtection.loadErrorTitle,
            alertText.dataProtection.loadErrorMessage
          );
        }

        const normalizedStoredTasks = Array.isArray(storedTasks)
          ? normalizeStoredTasks(storedTasks)
          : null;
        if (normalizedStoredTasks && storedNotes !== undefined) {
          const migrated = migrateLegacyTaskNotes(normalizedStoredTasks, storedNotes, {
            history: Array.isArray(storedHistory) ? storedHistory : [],
          });
          setTasks(migrated.tasks);
          setNotes(migrated.notes);
        } else {
          if (normalizedStoredTasks) {
            setTasks(normalizedStoredTasks);
          }
          if (storedNotes !== undefined) {
            setNotes(normalizeNoteCollection(storedNotes));
          }
        }

        if (storedSettings !== undefined) {
          const mergedSettings = {
            ...DEFAULT_USER_SETTINGS,
            ...(storedSettings ?? {}),
          };
          setUserSettings(mergedSettings);
          setActiveTab(mergedSettings.activeTab ?? DEFAULT_USER_SETTINGS.activeTab);
          setSelectedTagFilter(
            mergedSettings.selectedTagFilter ?? DEFAULT_USER_SETTINGS.selectedTagFilter
          );
          if (
            Array.isArray(storedTasks) &&
            storedTasks.length === 0 &&
            mergedSettings.onboardingCompleted !== true
          ) {
            setIsOnboardingOpen(true);
          }
        }

        if (Array.isArray(storedHistory)) {
          setHistory(storedHistory);
        }

        if (storedImages) {
          setCustomMonthImages(storedImages);
        }

        if (storedAppearance && typeof storedAppearance === 'object') {
          setMoodAppearance(storedAppearance);
        }

        if (storedMoods && typeof storedMoods === 'object') {
          setDayMoods(storedMoods);
        }

      } catch (error) {
        console.warn('Failed to load stored data', error);
        if (isMounted && !storageProtectionAlertShownRef.current) {
          storageProtectionAlertShownRef.current = true;
          const alertText = translations[DEFAULT_USER_SETTINGS.language] ?? translations.en;
          Alert.alert(
            alertText.dataProtection.loadErrorTitle,
            alertText.dataProtection.loadErrorMessage
          );
        }
      } finally {
        if (isMounted) {
          setIsHydrated(true);
        }
      }
    };

    void hydrateFromStorage();

    return () => {
      isMounted = false;
    };
  }, [normalizeStoredTasks]);

  const showStorageWriteAlert = useCallback(() => {
    const retryFailedWrites = async () => {
      const pendingWrites = Array.from(failedStorageWritesRef.current.entries());
      await Promise.all(
        pendingWrites.map(async ([storeKey, entry]) => {
          const saved = await entry.operation();
          if (saved && failedStorageWritesRef.current.get(storeKey) === entry) {
            failedStorageWritesRef.current.delete(storeKey);
          }
        })
      );
      if (failedStorageWritesRef.current.size > 0) {
        showStorageWriteAlert();
      } else {
        pendingStorageWriteAlertRef.current = false;
      }
    };
    Alert.alert(
      t.dataProtection.saveErrorTitle,
      t.dataProtection.saveErrorMessage,
      [
        { text: t.common.cancel, style: 'cancel' },
        { text: t.common.retry, onPress: () => void retryFailedWrites() },
      ]
    );
  }, [t.common.cancel, t.common.retry, t.dataProtection]);

  const reportStorageWriteResult = useCallback(
    async (storeKey, operation) => {
      const sequence = storageWriteSequenceRef.current + 1;
      storageWriteSequenceRef.current = sequence;
      latestStorageWriteSequenceRef.current.set(storeKey, sequence);
      const saved = await operation();
      if (latestStorageWriteSequenceRef.current.get(storeKey) !== sequence) {
        return saved;
      }
      if (saved) {
        const failedEntry = failedStorageWritesRef.current.get(storeKey);
        if (failedEntry && sequence >= failedEntry.sequence) {
          failedStorageWritesRef.current.delete(storeKey);
        }
        if (failedStorageWritesRef.current.size === 0) {
          pendingStorageWriteAlertRef.current = false;
        }
        return true;
      }

      const shouldNotify = failedStorageWritesRef.current.size === 0;
      const failedEntry = failedStorageWritesRef.current.get(storeKey);
      if (!failedEntry || sequence >= failedEntry.sequence) {
        failedStorageWritesRef.current.set(storeKey, { operation, sequence });
      }
      if (shouldNotify) {
        if (AppState.currentState === 'active') {
          showStorageWriteAlert();
        } else {
          pendingStorageWriteAlertRef.current = true;
        }
      }
      return false;
    },
    [showStorageWriteAlert]
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active' &&
        pendingStorageWriteAlertRef.current &&
        failedStorageWritesRef.current.size > 0
      ) {
        pendingStorageWriteAlertRef.current = false;
        showStorageWriteAlert();
      }
    });
    return () => subscription.remove();
  }, [showStorageWriteAlert]);

  useEffect(() => {
    if (!isHydrated || loadFailuresRef.current.tasks) {
      return undefined;
    }

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    const timeoutId = setTimeout(() => {
      const normalizedTasks = tasks.map((task) => ({
        ...task,
        repeat: normalizeRepeatConfig(task.repeat),
      }));
      void reportStorageWriteResult('tasks', () => saveTasks(normalizedTasks));
    }, 500);

    saveTimeoutRef.current = timeoutId;

    return () => {
      clearTimeout(timeoutId);
    };
  }, [isHydrated, reportStorageWriteResult, tasks]);

  useEffect(() => {
    if (!isHydrated || loadFailuresRef.current.settings) {
      return undefined;
    }

    if (settingsSaveTimeoutRef.current) {
      clearTimeout(settingsSaveTimeoutRef.current);
    }

    const timeoutId = setTimeout(() => {
      void reportStorageWriteResult('settings', () => saveUserSettings(userSettings));
    }, 500);

    settingsSaveTimeoutRef.current = timeoutId;

    return () => {
      clearTimeout(timeoutId);
    };
  }, [isHydrated, reportStorageWriteResult, userSettings]);

  useEffect(() => {
    if (!isHydrated || loadFailuresRef.current.history) {
      return undefined;
    }

    if (historySaveTimeoutRef.current) {
      clearTimeout(historySaveTimeoutRef.current);
    }

    const timeoutId = setTimeout(() => {
      void reportStorageWriteResult('history', () => saveHistory(history));
    }, 500);

    historySaveTimeoutRef.current = timeoutId;

    return () => {
      clearTimeout(timeoutId);
    };
  }, [history, isHydrated, reportStorageWriteResult]);

  useEffect(() => {
    if (!isHydrated || loadFailuresRef.current.moods) {
      return undefined;
    }

    if (dayMoodsSaveTimeoutRef.current) {
      clearTimeout(dayMoodsSaveTimeoutRef.current);
    }

    const timeoutId = setTimeout(() => {
      void reportStorageWriteResult('moods', () => saveDayMoods(dayMoods));
    }, 500);

    dayMoodsSaveTimeoutRef.current = timeoutId;

    return () => {
      clearTimeout(timeoutId);
    };
  }, [dayMoods, isHydrated, reportStorageWriteResult]);

  useEffect(() => {
    if (!isHydrated || loadFailuresRef.current.notes) {
      return undefined;
    }

    if (notesSaveTimeoutRef.current) {
      clearTimeout(notesSaveTimeoutRef.current);
    }

    const timeoutId = setTimeout(() => {
      void reportStorageWriteResult('notes', () => saveNotes(notes));
    }, 500);

    notesSaveTimeoutRef.current = timeoutId;

    return () => {
      clearTimeout(timeoutId);
    };
  }, [isHydrated, notes, reportStorageWriteResult]);

  useEffect(() => {
    tasksRef.current = tasks;
    userSettingsRef.current = userSettings;
    historyRef.current = history;
    dayMoodsRef.current = dayMoods;
    notesRef.current = notes;
    isHydratedRef.current = isHydrated;
  });


  // Flush imediato ao ir pra background: sem isso, mudanças feitas nos últimos
  // 500ms (debounce) se perdem se o sistema matar o app.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'background' && nextState !== 'inactive') {
        return;
      }
      if (!isHydratedRef.current) {
        return;
      }
      const failures = loadFailuresRef.current;
      if (!failures.tasks && Array.isArray(tasksRef.current)) {
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
        }
        const normalizedTasks = tasksRef.current.map((task) => ({
          ...task,
          repeat: normalizeRepeatConfig(task.repeat),
        }));
        void reportStorageWriteResult('tasks', () => saveTasks(normalizedTasks));
      }
      if (!failures.settings && userSettingsRef.current) {
        if (settingsSaveTimeoutRef.current) {
          clearTimeout(settingsSaveTimeoutRef.current);
          settingsSaveTimeoutRef.current = null;
        }
        void reportStorageWriteResult(
          'settings',
          () => saveUserSettings(userSettingsRef.current)
        );
      }
      if (!failures.history && Array.isArray(historyRef.current)) {
        if (historySaveTimeoutRef.current) {
          clearTimeout(historySaveTimeoutRef.current);
          historySaveTimeoutRef.current = null;
        }
        void reportStorageWriteResult('history', () => saveHistory(historyRef.current));
      }
      if (!failures.moods && dayMoodsRef.current) {
        if (dayMoodsSaveTimeoutRef.current) {
          clearTimeout(dayMoodsSaveTimeoutRef.current);
          dayMoodsSaveTimeoutRef.current = null;
        }
        void reportStorageWriteResult('moods', () => saveDayMoods(dayMoodsRef.current));
      }
      if (!failures.notes && notesRef.current) {
        if (notesSaveTimeoutRef.current) {
          clearTimeout(notesSaveTimeoutRef.current);
          notesSaveTimeoutRef.current = null;
        }
        void reportStorageWriteResult('notes', () => saveNotes(notesRef.current));
      }
    });

    return () => {
      subscription.remove();
    };
  }, [reportStorageWriteResult]);

  const showDataProtectionAlert = useCallback(() => {
    Alert.alert(
      t.dataProtection.loadErrorTitle,
      t.dataProtection.loadErrorMessage
    );
  }, [t.dataProtection]);

  const handleChangeMetrics = useCallback((metrics) => {
    if (!isHydrated || loadFailuresRef.current.settings) {
      showDataProtectionAlert();
      return false;
    }
    updateUserSettings({ discoverMetrics: normalizeMetricWorkspace(metrics) });
    return true;
  }, [isHydrated, showDataProtectionAlert, updateUserSettings]);

  const handleUpdateMonthImage = useCallback(
    async (monthIndex, uri) => {
      if (loadFailuresRef.current.images) {
        showDataProtectionAlert();
        return;
      }
      const updatedImages = {
        ...customMonthImages,
        [monthIndex]: uri,
      };

      setCustomMonthImages(updatedImages);
      await reportStorageWriteResult('images', () => saveMonthImages(updatedImages));
    },
    [customMonthImages, reportStorageWriteResult, showDataProtectionAlert]
  );

  const handleExportBackup = useCallback(async () => {
    try {
      const result = await exportAppBackup({
        tasks,
        userSettings,
        history,
        monthImages: customMonthImages,
        dayMoods,
        moodAppearance,
        notes,
        loadFailures: { ...loadFailuresRef.current },
      });
      if (result.status === 'cancelled') {
        return;
      }
      const messageTemplate = result.includesRecoveryData
        ? t.backup.successWithRecovery
        : t.backup.successMessage;
      // O nome mostrado é o da pasta no Android (onde as fotos foram junto) e
      // o do arquivo nas outras plataformas.
      let successMessage = messageTemplate
        .split('{fileName}')
        .join(result.uri ? result.fileName.replace(/\.json$/, '') : result.fileName);
      const copiedMediaCount = result.copiedMediaCount ?? 0;
      if (copiedMediaCount > 0) {
        successMessage += copiedMediaCount === 1
          ? t.backup.exportedMediaOne
          : t.backup.exportedMediaMany
              .split('{count}')
              .join(String(copiedMediaCount));
      } else if (Platform.OS === 'android' && result.referencedMediaCount === 0) {
        successMessage += t.backup.exportedMediaNone;
      }
      const failedMediaCount = result.failedMediaCount ?? 0;
      if (failedMediaCount > 0) {
        successMessage += failedMediaCount === 1
          ? t.backup.exportedMediaFailedOne
          : t.backup.exportedMediaFailedMany
              .split('{count}')
              .join(String(failedMediaCount));
      }
      Alert.alert(t.backup.successTitle, successMessage);
    } catch (error) {
      console.warn('Failed to export backup', error);
      Alert.alert(t.backup.errorTitle, t.backup.errorMessage);
    }
  }, [
    customMonthImages,
    dayMoods,
    history,
    moodAppearance,
    notes,
    t.backup,
    tasks,
    userSettings,
  ]);

  // O .txt sai em texto puro, então ele contorna a trava do diário por
  // natureza: exigir o desbloqueio antes é o que mantém a proteção honesta.
  const handleExportDiaryText = useCallback(async () => {
    try {
      const exportedAt = new Date().toISOString();
      const { contents, entryCount } = buildDiaryTextExport({
        dayMoods,
        language,
        labels: { ...t.diaryExport, levels: t.reflection.levels, tags: t.reflection.tags },
        exportedAt,
      });
      if (entryCount === 0) {
        Alert.alert(t.diaryExport.emptyTitle, t.diaryExport.emptyMessage);
        return;
      }
      if (!(await requestDiaryUnlock())) {
        return;
      }
      const result = await exportDiaryTextFile({
        contents,
        fileName: getDiaryExportFileName(exportedAt),
      });
      if (result.status === 'cancelled') {
        return;
      }
      const message = (entryCount === 1
        ? t.diaryExport.successMessageOne
        : t.diaryExport.successMessageMany
      )
        .split('{fileName}')
        .join(result.fileName)
        .split('{count}')
        .join(String(entryCount));
      Alert.alert(t.diaryExport.successTitle, message);
    } catch (error) {
      console.warn('Failed to export diary text', error);
      Alert.alert(t.diaryExport.errorTitle, t.diaryExport.errorMessage);
    }
  }, [dayMoods, language, requestDiaryUnlock, t.diaryExport, t.reflection]);

  const applyNavigationBarThemeForTab = useCallback(async (tabKey) => {
    if (Platform.OS !== 'android') {
      return;
    }

    const theme = getNavigationBarThemeForTab(tabKey);
    // Only adjust navigation bar button style. Android edge-to-edge prevents background/position
    // tweaks, and some devices warn when unsupported methods are called.
    if (!theme || !theme.buttonStyle) {
      return;
    }
    // Lazy-require to avoid importing when not available on platform
    const NavigationBar = require('expo-navigation-bar');
    if (NavigationBar?.setButtonStyleAsync) {
      try {
        await NavigationBar.setButtonStyleAsync(theme.buttonStyle);
      } catch (error) {
        // Ignore when navigation bar button style can't be updated
      }
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }

    void applyNavigationBarThemeForTab(activeTab);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void applyNavigationBarThemeForTab(activeTab);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [activeTab, applyNavigationBarThemeForTab]);

  const dynamicStyles = useMemo(
    () => ({
      content: {
        paddingHorizontal: horizontalPadding,
        paddingTop: isCompact ? 10 : 14,
      },
      calendarListContent: {
        paddingHorizontal: horizontalPadding,
        paddingTop: isCompact ? 24 : 32,
        paddingBottom: isCompact ? 56 : 72,
      },
      description: {
        fontSize: isCompact ? 15 : 16,
        lineHeight: isCompact ? 20 : 22,
      },
      emptyStateIllustration: {
        width: isCompact ? 220 : 260,
        height: isCompact ? 220 : 260,
        borderRadius: isCompact ? 110 : 130,
      },
      bottomBarContainer: {
        paddingHorizontal: 0,
        paddingBottom: insets.bottom,
        backgroundColor: '#ffffff',
      },
      bottomBar: {
        paddingHorizontal: bottomBarPadding,
        paddingVertical: isBottomBarLargeText ? 8 : isCompact ? 8 : 10,
      },
      tabLabel: {
        fontSize: isCompact ? 10 : 11,
        lineHeight: isCompact ? 12 : 14,
        marginTop: isBottomBarLargeText || isCompact ? 2 : 4,
      },
      tabGroup: {
        gap: isBottomBarLargeText ? 2 : 12,
      },
      tabButton: {
        paddingHorizontal: isBottomBarLargeText ? 1 : 0,
      },
      tabGroupLeft: {
        paddingRight: centerGap / 2,
        marginRight: isBottomBarLargeText ? 0 : centerGap / 4,
      },
      tabGroupRight: {
        paddingLeft: centerGap / 2,
        marginLeft: isBottomBarLargeText ? 0 : centerGap / 4,
      },
      addButton: {
        width: fabSize,
        height: fabSize,
        borderRadius: fabSize / 2,
        top: isCompact ? -20 : -24,
      },
    }),
    [
      bottomBarPadding,
      centerGap,
      fabSize,
      horizontalPadding,
      insets.bottom,
      isBottomBarLargeText,
      isCompact,
    ]
  );

  const openFabMenu = useCallback(() => {
    const now = Date.now();
    if (now - lastToggleRef.current < 200) {
      return;
    }
    lastToggleRef.current = now;
    if (isFabOpen) {
      return;
    }
    setIsFabMenuMounted(true);
    setIsFabOpen(true);
    triggerImpact(Haptics.ImpactFeedbackStyle.Light);
  }, [isFabOpen]);

  const closeFabMenu = useCallback(() => {
    if (!isFabOpen && !isFabMenuMounted) {
      return;
    }
    const now = Date.now();
    if (now - lastToggleRef.current < 200) {
      return;
    }
    lastToggleRef.current = now;
    setIsFabOpen(false);
  }, [isFabMenuMounted, isFabOpen]);

  // Abrir uma folha nao pode esperar a animacao/debounce do menu central:
  // esses cards têm elevation propria no Android e poderiam atravessar o
  // editor por alguns frames. Desmontamos a camada no mesmo render.
  const dismissFabMenuImmediately = useCallback(() => {
    overlayOpacity.stopAnimation();
    actionsScale.stopAnimation();
    actionsOpacity.stopAnimation();
    actionsTranslateY.stopAnimation();
    overlayOpacity.setValue(0);
    actionsScale.setValue(0.85);
    actionsOpacity.setValue(0);
    actionsTranslateY.setValue(12);
    setIsFabOpen(false);
    setIsFabMenuMounted(false);
  }, [actionsOpacity, actionsScale, actionsTranslateY, overlayOpacity]);

  const handleToggleFab = useCallback(() => {
    if (isFabOpen) {
      closeFabMenu();
    } else {
      openFabMenu();
    }
  }, [closeFabMenu, isFabOpen, openFabMenu]);

  const handleAddHabit = useCallback(() => {
    triggerImpact(Haptics.ImpactFeedbackStyle.Light);
    dismissFabMenuImmediately();
    setHabitSheetMode('create');
    setHabitSheetInitialTask(null);
    setIsHabitSheetOpen(true);
  }, [dismissFabMenuImmediately]);

  const handleAddReflection = useCallback(() => {
    triggerImpact(Haptics.ImpactFeedbackStyle.Light);
    dismissFabMenuImmediately();
    setReflectionDateKey(selectedDateKey);
  }, [dismissFabMenuImmediately, selectedDateKey]);

  const handleEditReflectionForDate = useCallback((dateKey) => {
    setReflectionDateKey(dateKey);
  }, []);

  const handleSelectTimelineReflection = useCallback((dateKey) => {
    const date = normalizeDateValue(dateKey);
    if (date) {
      setSelectedDate(date);
    }
    setActivityOpen(false);
    setReflectionDateKey(dateKey);
  }, []);

  const handleCloseReflection = useCallback(() => {
    setReflectionDateKey(null);
  }, []);

  const handleSaveDayMood = useCallback((dateKey, mood) => {
    setDayMoods((previous) => {
      const next = { ...previous };
      if (mood) {
        next[dateKey] = { ...mood, updatedAt: new Date().toISOString() };
      } else {
        delete next[dateKey];
      }
      return next;
    });
    setReflectionDateKey(null);
    triggerSelection();
  }, []);

  // Aparência é pequena e muda raramente: salva na hora, sem debounce.
  // Arquivo antigo substituído é apagado depois pela limpeza de órfãos.
  const handleSetMoodAppearance = useCallback(
    (level, uri) => {
      if (loadFailuresRef.current.appearance) {
        showDataProtectionAlert();
        return;
      }
      setMoodAppearance((previous) => {
        const next = { ...previous };
        if (uri) {
          next[level] = uri;
        } else {
          delete next[level];
        }
        void reportStorageWriteResult('appearance', () => saveMoodAppearance(next));
        return next;
      });
    },
    [reportStorageWriteResult, showDataProtectionAlert]
  );

  const handleCloseCreateHabit = useCallback(() => {
    setIsHabitSheetOpen(false);
    setHabitSheetMode('create');
    setHabitSheetInitialTask(null);
  }, []);

  const handleSelectDate = useCallback(
    (date) => {
      const normalized = normalizeDateValue(date);
      const targetDateKey = normalized ? getDateKey(normalized) : null;
      if (
        !normalized ||
        !targetDateKey ||
        targetDateKey === selectedDateKey ||
        todayPageTransitioningRef.current
      ) {
        return;
      }

      triggerSelection();
      const dayOffset = getCalendarDayOffset(selectedDate, normalized);
      const shouldAnimate = activeTab === 'today' && !prefersReducedMotion && dayOffset !== 0;

      if (!shouldAnimate) {
        todayPageTransitionSequenceRef.current += 1;
        todayPageTranslateX.stopAnimation();
        todayPageOpacity.stopAnimation();
        todayPageTranslateX.setValue(0);
        todayPageOpacity.setValue(1);
        setPendingTodayDateKey(null);
        if (
          Math.abs(getCalendarDayOffset(todayDateWindowAnchor, normalized)) >
          TODAY_DATE_WINDOW_RADIUS - TODAY_VISIBLE_DATE_RADIUS
        ) {
          setTodayDateWindowAnchor(new Date(normalized));
        }
        setSelectedDate(normalized);
        return;
      }

      const direction = dayOffset > 0 ? 1 : -1;
      const targetDateOffsetFromWindow = getCalendarDayOffset(
        todayDateWindowAnchor,
        normalized
      );
      const canCenterTarget =
        Math.abs(targetDateOffsetFromWindow) <=
        TODAY_DATE_WINDOW_RADIUS - TODAY_VISIBLE_DATE_RADIUS;
      const transitionSequence = todayPageTransitionSequenceRef.current + 1;
      todayPageTransitionSequenceRef.current = transitionSequence;
      todayPageTransitioningRef.current = true;
      setIsTodayPageTransitioning(true);
      setPendingTodayDateKey(targetDateKey);

      if (canCenterTarget) {
        const targetIndex = TODAY_DATE_WINDOW_RADIUS + targetDateOffsetFromWindow;
        todayDayStripRef.current?.scrollToOffset({
          offset: (targetIndex - TODAY_VISIBLE_DATE_RADIUS) * todayDayItemWidth,
          animated: true,
        });
      }

      Animated.parallel([
        Animated.timing(todayPageTranslateX, {
          toValue: -direction * todayPageTravelDistance,
          duration: TODAY_DATE_TRANSITION_OUT_MS,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(todayPageOpacity, {
          toValue: 0,
          duration: TODAY_DATE_TRANSITION_OUT_MS,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(({ finished }) => {
        if (!finished || transitionSequence !== todayPageTransitionSequenceRef.current) {
          todayPageTransitioningRef.current = false;
          setIsTodayPageTransitioning(false);
          setPendingTodayDateKey(null);
          return;
        }

        if (!canCenterTarget) {
          setTodayDateWindowAnchor(new Date(normalized));
        }
        setSelectedDate(normalized);
        setPendingTodayDateKey(null);
        todayPageTranslateX.setValue(direction * todayPageTravelDistance);
        todayPageOpacity.setValue(0);

        requestAnimationFrame(() => {
          if (transitionSequence !== todayPageTransitionSequenceRef.current) {
            return;
          }
          Animated.parallel([
            Animated.timing(todayPageTranslateX, {
              toValue: 0,
              duration: TODAY_DATE_TRANSITION_IN_MS,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(todayPageOpacity, {
              toValue: 1,
              duration: TODAY_DATE_TRANSITION_IN_MS,
              easing: Easing.out(Easing.quad),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]).start(({ finished: didFinishEntering }) => {
            if (transitionSequence === todayPageTransitionSequenceRef.current) {
              if (!didFinishEntering) {
                todayPageTranslateX.setValue(0);
                todayPageOpacity.setValue(1);
              }
              todayPageTransitioningRef.current = false;
              setIsTodayPageTransitioning(false);
            }
          });
        });
      });
    },
    [
      activeTab,
      prefersReducedMotion,
      selectedDate,
      selectedDateKey,
      todayDayItemWidth,
      todayDateWindowAnchor,
      todayPageOpacity,
      todayPageTranslateX,
      todayPageTravelDistance,
    ]
  );

  const handleChangeTab = useCallback(
    (tabKey) => {
      triggerImpact(Haptics.ImpactFeedbackStyle.Light);
      // Notes and Metrics are child pages of Discover. Main navigation
      // returns that section to its root, including tapping Discover itself.
      setIsNotesOpen(false);
      setIsMetricsOpen(false);
      setActiveTab(tabKey);
      updateUserSettings({ activeTab: tabKey });
      void applyNavigationBarThemeForTab(tabKey);
    },
    [applyNavigationBarThemeForTab, updateUserSettings]
  );

  const completeOnboarding = useCallback(() => {
    setIsOnboardingOpen(false);
    updateUserSettings({ onboardingCompleted: true });
  }, [updateUserSettings]);

  const handleCreateFromOnboarding = useCallback(() => {
    completeOnboarding();
    handleAddHabit();
  }, [completeOnboarding, handleAddHabit]);

  const handleSkipOnboarding = useCallback(() => {
    completeOnboarding();
  }, [completeOnboarding]);

  const handleReturnToToday = useCallback(() => {
    handleSelectDate(today);
  }, [handleSelectDate, today]);

  const handleSelectTagFilter = useCallback(
    (filterKey) => {
      if (
        !filterKey ||
        filterKey === selectedTagFilter ||
        todayPageTransitioningRef.current
      ) {
        return;
      }

      triggerSelection();
      const filterOrder = ['all', ...tagOptions.map((option) => option.key)];
      const currentIndex = Math.max(0, filterOrder.indexOf(selectedTagFilter));
      const targetIndex = Math.max(0, filterOrder.indexOf(filterKey));
      const direction = targetIndex >= currentIndex ? 1 : -1;
      const shouldAnimate = activeTab === 'today' && !prefersReducedMotion;
      const applyFilter = () => {
        setSelectedTagFilter(filterKey);
        updateUserSettings({ selectedTagFilter: filterKey });
      };

      if (!shouldAnimate) {
        todayPageTransitionSequenceRef.current += 1;
        todayCardsTranslateX.stopAnimation();
        todayCardsOpacity.stopAnimation();
        todayCardsTranslateX.setValue(0);
        todayCardsOpacity.setValue(1);
        applyFilter();
        return;
      }

      const transitionSequence = todayPageTransitionSequenceRef.current + 1;
      todayPageTransitionSequenceRef.current = transitionSequence;
      todayPageTransitioningRef.current = true;
      setIsTodayPageTransitioning(true);

      Animated.parallel([
        Animated.timing(todayCardsTranslateX, {
          toValue: -direction * todayPageTravelDistance,
          duration: TODAY_DATE_TRANSITION_OUT_MS,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(todayCardsOpacity, {
          toValue: 0,
          duration: TODAY_DATE_TRANSITION_OUT_MS,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(({ finished }) => {
        if (!finished || transitionSequence !== todayPageTransitionSequenceRef.current) {
          todayCardsTranslateX.setValue(0);
          todayCardsOpacity.setValue(1);
          todayPageTransitioningRef.current = false;
          setIsTodayPageTransitioning(false);
          return;
        }

        applyFilter();
        todayCardsTranslateX.setValue(direction * todayPageTravelDistance);
        todayCardsOpacity.setValue(0);

        requestAnimationFrame(() => {
          if (transitionSequence !== todayPageTransitionSequenceRef.current) {
            return;
          }
          Animated.parallel([
            Animated.timing(todayCardsTranslateX, {
              toValue: 0,
              duration: TODAY_DATE_TRANSITION_IN_MS,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(todayCardsOpacity, {
              toValue: 1,
              duration: TODAY_DATE_TRANSITION_IN_MS,
              easing: Easing.out(Easing.quad),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]).start(({ finished: didFinishEntering }) => {
            if (transitionSequence === todayPageTransitionSequenceRef.current) {
              if (!didFinishEntering) {
                todayCardsTranslateX.setValue(0);
                todayCardsOpacity.setValue(1);
              }
              todayPageTransitioningRef.current = false;
              setIsTodayPageTransitioning(false);
            }
          });
        });
      });
    },
    [
      activeTab,
      prefersReducedMotion,
      selectedTagFilter,
      tagOptions,
      todayCardsOpacity,
      todayCardsTranslateX,
      todayPageTravelDistance,
      updateUserSettings,
    ]
  );

  // `dateKey` continua sendo a data (confete, histórico, celebração do dia);
  // `occurrenceKey` é o índice em `completedDates`. Numa tarefa com uma
  // ocorrência por dia os dois são a mesma string — que é o que já estava
  // gravado antes de existir aula de manhã e de tarde na mesma segunda.
  const handleToggleTaskCompletion = useCallback(
    (taskId, dateKey = selectedDateKey, occurrenceKey = null) => {
      const initialDateKey = dateKey ?? selectedDateKey;
      const targetTask = getTaskForDate(tasksRef.current?.find((task) => task.id === taskId), initialDateKey);
      if (!targetTask || isPassiveTaskType(targetTask)) {
        return;
      }
      const resolvedDateKey =
        initialDateKey ??
        targetTask?.dateKey ??
        (targetTask?.date ? getDateKey(targetTask.date) : null);
      const resolvedOccurrenceKey = occurrenceKey ?? resolvedDateKey;
      const wasCompleted = targetTask
        ? getTaskCompletionStatus(targetTask, resolvedOccurrenceKey)
        : false;

      pendingCompletionActionDateRef.current = !wasCompleted ? resolvedDateKey : null;

      triggerImpact(Haptics.ImpactFeedbackStyle.Light);
      setTasks((previous) =>
        previous.map((task) => {
          if (task.id !== taskId) {
            return task;
          }

          const completedDates = { ...(task.completedDates ?? {}) };
          const isCompletedForDate = getTaskCompletionStatus(task, resolvedOccurrenceKey);

          if (isCompletedForDate) {
            delete completedDates[resolvedOccurrenceKey];
          } else if (resolvedOccurrenceKey) {
            completedDates[resolvedOccurrenceKey] = true;
          }

          return {
            ...task,
            completedDates,
          };
        })
      );

      appendHistoryEntry('task_completion_toggled', createTaskHistoryDetails(targetTask, {
        dateKey: resolvedDateKey,
        completed: !wasCompleted,
      }));
    },
    [appendHistoryEntry, selectedDateKey]
  );

  // O card marca uma aula; o modal de detalhes fala do dia inteiro e mostra
  // "concluída" só quando todas as ocorrências estão marcadas — então o botão
  // dele marca (ou desmarca) todas de uma vez.
  const handleToggleTaskDayCompletion = useCallback(
    (taskId, dateKey = selectedDateKey) => {
      const targetTask = getTaskForDate(tasksRef.current?.find((task) => task.id === taskId), dateKey);
      if (!targetTask || isPassiveTaskType(targetTask)) {
        return;
      }
      const resolvedDateKey =
        dateKey ??
        selectedDateKey ??
        targetTask?.dateKey ??
        (targetTask?.date ? getDateKey(targetTask.date) : null);
      if (!resolvedDateKey) {
        return;
      }
      const occurrenceKeys = getTaskOccurrencesForDate(targetTask, resolvedDateKey).map(
        (occurrence) => getOccurrenceKey(resolvedDateKey, occurrence.id)
      );
      const wasCompleted = occurrenceKeys.every((key) =>
        getTaskCompletionStatus(targetTask, key)
      );

      pendingCompletionActionDateRef.current = !wasCompleted ? resolvedDateKey : null;

      triggerImpact(Haptics.ImpactFeedbackStyle.Light);
      setTasks((previous) =>
        previous.map((task) => {
          if (task.id !== taskId) {
            return task;
          }
          const completedDates = { ...(task.completedDates ?? {}) };
          occurrenceKeys.forEach((key) => {
            if (wasCompleted) {
              delete completedDates[key];
            } else {
              completedDates[key] = true;
            }
          });
          return { ...task, completedDates };
        })
      );

      appendHistoryEntry('task_completion_toggled', createTaskHistoryDetails(targetTask, {
        dateKey: resolvedDateKey,
        completed: !wasCompleted,
      }));
    },
    [appendHistoryEntry, selectedDateKey]
  );

  const convertSubtasks = useCallback((subtasks, existing = []) => {
    const now = Date.now();
    return reconcileSubtaskEntries(subtasks, existing,
      (index) => `${now}-${index}-${Math.random().toString(36).slice(2, 8)}`);
  }, []);

  const getUniqueTitle = useCallback(
    (requestedTitle, excludeTaskId) => {
      const baseTitle = (requestedTitle || t.common.untitledTask).trim() || t.common.untitledTask;
      const normalizedBase = baseTitle.toLowerCase();

      const existingTitles = new Set(
        tasks
          .filter((task) => task.id !== excludeTaskId)
          .map((task) => (task.title || '').trim().toLowerCase())
      );

      if (!existingTitles.has(normalizedBase)) {
        return baseTitle;
      }

      let suffix = 1;
      let candidate = `${baseTitle} ${suffix}`;
      while (existingTitles.has(candidate.toLowerCase())) {
        suffix += 1;
        candidate = `${baseTitle} ${suffix}`;
      }
      return candidate;
    },
    [t.common.untitledTask, tasks]
  );

  const getReminderContent = useCallback(
    (task) =>
      buildTaskReminderContent(
        task,
        t.notifications,
        userSettings.privateNotificationContent
      ),
    [t.notifications, userSettings.privateNotificationContent]
  );

  const updateTaskReminderSchedule = useCallback((taskId, result) => {
    setTasks((previous) =>
      previous.map((task) => {
        if (
          task.id !== taskId ||
          getTaskReminderFingerprint(task) !== result.fingerprint
        ) {
          return task;
        }
        return {
          ...task,
          notificationIds: result.notificationIds ?? [],
          notificationId: result.notificationId ?? null,
          notificationScheduleMode: result.mode ?? null,
        };
      })
    );
  }, []);

  const showReminderSchedulingError = useCallback(
    (status) => {
      if (status === 'permission-denied') {
        Alert.alert(
          t.notifications.permissionTitle,
          t.notifications.permissionMessage
        );
        return;
      }
      if (status === 'invalid-time') {
        Alert.alert(
          t.notifications.timeRequiredTitle,
          t.notifications.timeRequiredMessage
        );
        return;
      }
      if (status === 'no-upcoming') {
        Alert.alert(
          t.notifications.noUpcomingTitle,
          t.notifications.noUpcomingMessage
        );
        return;
      }
      if (status === 'unsupported') {
        Alert.alert(
          t.notifications.unsupportedTitle,
          t.notifications.unsupportedMessage
        );
        return;
      }
      if (status === 'error') {
        Alert.alert(
          t.notifications.scheduleErrorTitle,
          t.notifications.scheduleErrorMessage
        );
      }
    },
    [t.notifications]
  );

  const refreshTaskReminder = useCallback(
    async (task, existingTask = null, { notifyOnFailure = false } = {}) => {
      try {
        if (existingTask) {
          await cancelTaskReminders(existingTask);
        }
        const result = await scheduleTaskReminders(task, {
          requestPermission: false,
          content: getReminderContent(task),
        });
        updateTaskReminderSchedule(task.id, result);
        if (notifyOnFailure) {
          showReminderSchedulingError(result.status);
        }
        return result;
      } catch (error) {
        const result = {
          status: 'error',
          mode: null,
          notificationIds: [],
          notificationId: null,
          fingerprint: getTaskReminderFingerprint(task),
          error,
        };
        updateTaskReminderSchedule(task.id, result);
        if (notifyOnFailure) {
          showReminderSchedulingError(result.status);
        }
        return result;
      }
    },
    [getReminderContent, showReminderSchedulingError, updateTaskReminderSchedule]
  );

  const handleUndoTaskDeletion = useCallback(() => {
    if (!pendingTaskDeletion) {
      return;
    }
    if (taskDeleteUndoTimeoutRef.current) {
      clearTimeout(taskDeleteUndoTimeoutRef.current);
      taskDeleteUndoTimeoutRef.current = null;
    }
    const restoredTask = {
      ...pendingTaskDeletion.task,
      notificationIds: [],
      notificationId: null,
      notificationScheduleMode: null,
    };
    setPendingTaskDeletion(null);
    setTasks((previous) =>
      restoreDeletedTaskAtIndex(
        previous,
        restoredTask,
        pendingTaskDeletion.originalIndex
      )
    );
    setHistory((previous) =>
      previous.filter((entry) => entry.id !== pendingTaskDeletion.historyEntryId)
    );
    void refreshTaskReminder(restoredTask, null, { notifyOnFailure: true });
    AccessibilityInfo.announceForAccessibility(t.taskCard.restoredTask);
  }, [pendingTaskDeletion, refreshTaskReminder, t.taskCard.restoredTask]);

  // Arquivar tira a tarefa da agenda a partir de hoje, preservando o histórico.
  const handleArchiveProfileTasks = useCallback(
    (taskIds) => {
      const idSet = new Set(taskIds);
      tasks.forEach((task) => {
        if (idSet.has(task.id) && !task.archived) {
          void cancelTaskReminders(task);
        }
      });
      setTasks((previous) =>
        previous.map((task) =>
          idSet.has(task.id) && !task.archived
            ? {
                ...task,
                archived: true,
                archivedAt: todayKey,
                notificationIds: [],
                notificationId: null,
                notificationScheduleMode: null,
              }
            : task
        )
      );
    },
    [tasks, todayKey]
  );

  // Reativar limpa o arquivamento; tarefa avulsa com data passada volta para hoje.
  const handleUnarchiveProfileTasks = useCallback(
    (taskIds) => {
      const idSet = new Set(taskIds);
      const updatedById = new Map();
      tasks.forEach((task) => {
        if (!idSet.has(task.id)) {
          return;
        }
        // Medido ANTES de limpar: `cleared` já perdeu o `archivedAt`, que é
        // justamente o marco de quando a tarefa parou.
        const pausedTooLong = shouldResetStreakAfterPause(task, todayKey);
        const cleared = {
          ...task,
          archived: false,
          archivedAt: null,
          // Ficou guardada tempo demais: o que vem agora é outra tentativa, e
          // a sequência recomeça do zero em vez de emendar no que era antes.
          ...(pausedTooLong ? { streakResetAt: todayKey } : {}),
        };
        // Tarefa avulsa vencida volta com uma ocorrência nova valendo hoje.
        // Antes a data de início era sobrescrita para hoje: além de mentir
        // sobre quando a tarefa começou, isso re-faseava a recorrência inteira,
        // porque a fase é ancorada nessa data.
        const currentVersion = getCurrentScheduleVersion(cleared);
        const next = isTaskExpired(cleared, todayKey)
          ? withScheduleMirror({
              ...cleared,
              schedule: appendScheduleVersion(cleared, {
                effectiveFrom: todayKey,
                // A data final vencida sai junto: mantê-la faria a versão nova
                // já nascer expirada e o botão "Reativar" não fazer nada.
                repeat: clearExpiredRepeatEnd(
                  currentVersion?.repeat ?? cleared.repeat,
                  todayKey
                ),
                time: currentVersion?.time ?? cleared.time,
              }),
            })
          : cleared;
        updatedById.set(task.id, next);
      });
      if (updatedById.size === 0) {
        return;
      }
      setTasks((previous) =>
        previous.map((task) => updatedById.get(task.id) ?? task)
      );
      updatedById.forEach((task) => {
        void refreshTaskReminder(task, null, { notifyOnFailure: false });
      });
    },
    [refreshTaskReminder, tasks, todayKey]
  );

  const handleToggleProfileTaskArchive = useCallback(
    (taskId) => {
      const task = tasks.find((current) => current.id === taskId);
      if (!task) {
        return;
      }
      // Mesmo critério do modal: avulsa vencida aparece na aba Arquivadas,
      // então "Reativar" nela agenda uma ocorrência nova para hoje.
      if (isTaskInactive(task, todayKey)) {
        handleUnarchiveProfileTasks([taskId]);
      } else {
        handleArchiveProfileTasks([taskId]);
      }
    },
    [handleArchiveProfileTasks, handleUnarchiveProfileTasks, tasks, todayKey]
  );

  const handleToggleProfileTaskPin = useCallback((taskId) => {
    setTasks((previous) =>
      previous.map((task) =>
        task.id === taskId
          ? { ...task, profilePinned: !task.profilePinned }
          : task
      )
    );
  }, []);

  const pendingTaskDeletionMessage = pendingTaskDeletion
    ? t.taskCard.deletedTask.replace(
        '{title}',
        pendingTaskDeletion.task.title ?? t.common.untitledTask
      )
    : null;
  const pendingTaskArchiveMessage = pendingTaskArchive
    ? t.taskCard.archivedTask.replace(
        '{title}',
        pendingTaskArchive.title ?? t.common.untitledTask
      )
    : null;

  const reconcileAllTaskReminders = useCallback(
    async (taskSnapshot) => {
      pendingReminderReconciliationRef.current = {
        tasks: taskSnapshot,
        getContent: getReminderContent,
      };
      if (reminderReconciliationInFlightRef.current) {
        return;
      }
      reminderReconciliationInFlightRef.current = true;
      try {
        while (pendingReminderReconciliationRef.current) {
          const request = pendingReminderReconciliationRef.current;
          pendingReminderReconciliationRef.current = null;
          try {
            const result = await reconcileTaskReminderSchedules(request.tasks, {
              getContent: request.getContent,
            });
            if (result.errors.length) {
              console.warn('Failed to reconcile some task reminders', result.errors);
            }
            if (!result.updates.length) {
              continue;
            }

            const currentTasksById = new Map(
              (tasksRef.current ?? []).map((task) => [task.id, task])
            );
            const applicableUpdates = result.updates.filter((update) => {
              const currentTask = currentTasksById.get(update.taskId);
              const isCurrent =
                currentTask &&
                getTaskReminderFingerprint(currentTask) === update.fingerprint;
              if (!isCurrent && update.notificationIds?.length) {
                void cancelTaskReminders(update.notificationIds);
              }
              return isCurrent;
            });
            if (!applicableUpdates.length) {
              continue;
            }

            const updatesById = new Map(
              applicableUpdates.map((update) => [update.taskId, update])
            );
            setTasks((previous) =>
              previous.map((task) => {
                const update = updatesById.get(task.id);
                if (!update || getTaskReminderFingerprint(task) !== update.fingerprint) {
                  return task;
                }
                return {
                  ...task,
                  notificationIds: update.notificationIds,
                  notificationId: update.notificationId,
                  notificationScheduleMode: update.notificationScheduleMode,
                };
              })
            );
          } catch (error) {
            console.warn('Failed to reconcile task reminders', error);
          }
        }
      } finally {
        reminderReconciliationInFlightRef.current = false;
      }
    },
    [getReminderContent]
  );

  useEffect(() => {
    if (!isHydrated || didInitialReminderReconciliationRef.current) {
      return;
    }
    didInitialReminderReconciliationRef.current = true;
    void reconcileAllTaskReminders(tasks);
  }, [isHydrated, reconcileAllTaskReminders, tasks]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    const signature = `${language}:${userSettings.privateNotificationContent !== false}`;
    if (reminderContentSignatureRef.current === null) {
      reminderContentSignatureRef.current = signature;
      return;
    }
    if (reminderContentSignatureRef.current === signature) {
      return;
    }
    reminderContentSignatureRef.current = signature;
    void reconcileAllTaskReminders(tasksRef.current ?? []);
  }, [
    isHydrated,
    language,
    reconcileAllTaskReminders,
    userSettings.privateNotificationContent,
  ]);

  useEffect(() => {
    if (!isHydrated) {
      return undefined;
    }
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void reconcileAllTaskReminders(tasksRef.current ?? []);
      }
    });
    const notificationSubscription = NOTIFICATIONS_SUPPORTED
      ? Notifications.addNotificationReceivedListener(() => {
          void reconcileAllTaskReminders(tasksRef.current ?? []);
        })
      : null;
    return () => {
      subscription.remove();
      notificationSubscription?.remove();
    };
  }, [isHydrated, reconcileAllTaskReminders]);

  useEffect(() => {
    if (!pendingImportedReminderReconciliationRef.current) {
      return;
    }
    pendingImportedReminderReconciliationRef.current = false;
    reminderContentSignatureRef.current =
      `${language}:${userSettings.privateNotificationContent !== false}`;
    void reconcileAllTaskReminders(tasks);
  }, [language, reconcileAllTaskReminders, tasks, userSettings.privateNotificationContent]);

  const applyImportedBackup = useCallback(
    async (importedData) => {
      const rawSettings = importedData.userSettings ?? {};
      const nextSettings = {
        ...DEFAULT_USER_SETTINGS,
        language: rawSettings.language === 'pt' ? 'pt' : 'en',
        activeTab: ['today', 'calendar', 'discover', 'profile'].includes(rawSettings.activeTab)
          ? rawSettings.activeTab
          : DEFAULT_USER_SETTINGS.activeTab,
        selectedTagFilter:
          typeof rawSettings.selectedTagFilter === 'string'
            ? rawSettings.selectedTagFilter
            : DEFAULT_USER_SETTINGS.selectedTagFilter,
        privateNotificationContent: rawSettings.privateNotificationContent !== false,
        // This is a device security preference, so a data backup must not
        // silently enable or disable it when restored.
        protectPrivateReflections: isDiaryPrivacyEnabled,
        ...normalizeNotePrivacy(rawSettings),
        onboardingCompleted: rawSettings.onboardingCompleted === true,
        discoverMetrics: normalizeMetricWorkspace(rawSettings.discoverMetrics),
      };
      const normalizedTasksWithLegacyNotes = normalizeStoredTasks(
        importedData.tasks.map((task) =>
          task?.type === 'list' || task?.type === 'normal'
            ? { ...task, type: 'default' }
            : task
        )
      ).map((task) => {
        const { typeLabel, ...restTask } = task;
        return {
          ...restTask,
          notificationIds: [],
          notificationId: null,
          notificationScheduleMode: null,
        };
      });
      const nextHistory = importedData.history.slice();
      const migratedNotes = migrateLegacyTaskNotes(
        normalizedTasksWithLegacyNotes,
        importedData.notes,
        { history: nextHistory }
      );
      const normalizedTasks = migratedNotes.tasks;
      const nextNotes = migratedNotes.notes;
      const replacementData = {
        tasks: normalizedTasks,
        userSettings: nextSettings,
        history: nextHistory,
        monthImages: importedData.monthImages,
        dayMoods: importedData.dayMoods,
        moodAppearance: importedData.moodAppearance,
        notes: nextNotes,
      };

      [
        saveTimeoutRef,
        settingsSaveTimeoutRef,
        historySaveTimeoutRef,
        dayMoodsSaveTimeoutRef,
        notesSaveTimeoutRef,
      ].forEach((timeoutRef) => {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
      });

      const saved = await replaceStoredAppData(replacementData);
      if (!saved) {
        // Reagenda os autosaves atuais que foram cancelados antes da tentativa.
        setTasks((previous) => previous.slice());
        setUserSettings((previous) => ({ ...previous }));
        setHistory((previous) => previous.slice());
        setDayMoods((previous) => ({ ...previous }));
        setNotes((previous) => previous.slice());
        Alert.alert(t.backup.restoreErrorTitle, t.backup.restoreErrorMessage);
        return;
      }

      await Promise.all(
        tasks.map((task) => cancelTaskReminders(task).catch(() => undefined))
      );
      loadFailuresRef.current = {
        tasks: false,
        settings: false,
        history: false,
        images: false,
        moods: false,
        appearance: false,
        notes: false,
      };
      failedStorageWritesRef.current.clear();
      latestStorageWriteSequenceRef.current.clear();
      pendingStorageWriteAlertRef.current = false;
      storageProtectionAlertShownRef.current = false;
      pendingImportedReminderReconciliationRef.current = true;

      setTasks(normalizedTasks);
      setUserSettings(nextSettings);
      setActiveTab(nextSettings.activeTab);
      setSelectedTagFilter(nextSettings.selectedTagFilter);
      setHistory(nextHistory);
      setCustomMonthImages(importedData.monthImages);
      setDayMoods(importedData.dayMoods);
      setMoodAppearance(importedData.moodAppearance);
      setNotes(nextNotes);
      notesPrivacyGenerationRef.current += 1;
      setNotesUnlocked(false);
      setIsNotesOpen(false);
      setIsMetricsOpen(false);
      setActiveTaskId(null);
      setActiveProfileTaskId(null);
      setProfileFilterId(null);
      setReportDate(null);
      setReflectionDateKey(null);
      setProfileTasksOpen(false);
      setActivityOpen(false);
      setLocalSummaryOpen(false);
      setSettingsOpen(false);
      Alert.alert(t.backup.restoreSuccessTitle, t.backup.restoreSuccessMessage);
    },
    [isDiaryPrivacyEnabled, normalizeStoredTasks, t.backup, tasks]
  );

  const handleImportBackup = useCallback(async () => {
    try {
      const selected = await selectLatestAppBackupFromDirectory();
      if (selected.status === 'cancelled') {
        return;
      }
      if (selected.status === 'unsupported') {
        Alert.alert(t.backup.unsupportedTitle, t.backup.unsupportedMessage);
        return;
      }
      if (selected.status !== 'selected') {
        Alert.alert(t.backup.notFoundTitle, t.backup.notFoundMessage);
        return;
      }

      const prepared = await prepareImportedBackupData(selected.data, {
        mediaFiles: selected.payload?.media?.files ?? [],
        bundleMediaUris: selected.bundleMediaUris ?? [],
      });
      const locale = language === 'pt' ? 'pt-BR' : 'en-US';
      const exportedDate = new Date(selected.preview.exportedAt).toLocaleString(locale);
      const replaceToken = (value, token, replacement) =>
        value.split(token).join(String(replacement));
      let previewMessage = t.backup.previewMessage;
      [
        ['{date}', exportedDate],
        ['{tasks}', selected.preview.taskCount],
        ['{reflections}', selected.preview.reflectionCount],
        ['{notes}', selected.preview.noteCount],
        ['{history}', selected.preview.historyCount],
        ['{media}', selected.preview.referencedMediaCount],
      ].forEach(([token, value]) => {
        previewMessage = replaceToken(previewMessage, token, value);
      });
      if (prepared.restoredMediaCount > 0) {
        previewMessage += prepared.restoredMediaCount === 1
          ? t.backup.restoredMediaOne
          : replaceToken(
              t.backup.restoredMediaMany,
              '{count}',
              prepared.restoredMediaCount
            );
      }
      if (prepared.missingMediaCount > 0) {
        previewMessage += prepared.missingMediaCount === 1
          ? t.backup.missingMediaOne
          : replaceToken(
              t.backup.missingMediaMany,
              '{count}',
              prepared.missingMediaCount
            );
      }
      previewMessage += t.backup.replaceWarning;

      Alert.alert(t.backup.previewTitle, previewMessage, [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.backup.restoreConfirm,
          style: 'destructive',
          onPress: () => void applyImportedBackup(prepared.data),
        },
      ]);
    } catch (error) {
      console.warn('Failed to import backup', error);
      Alert.alert(t.backup.importErrorTitle, t.backup.importErrorMessage);
    }
  }, [applyImportedBackup, language, t.backup, t.common.cancel]);

  const handleCreateHabit = useCallback((habit) => {
    const normalizedDate = new Date(habit?.startDate ?? new Date());
    normalizedDate.setHours(0, 0, 0, 0);
    const dateKey = getDateKey(normalizedDate);
    const color = habit?.color ?? '#d1d7ff';
    const title = getUniqueTitle(habit?.title, null);
    const repeat = normalizeRepeatConfig(habit?.repeat);
    const newTask = withScheduleMirror({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      color,
      emoji: habit?.emoji ?? '✅',
      customImage: habit?.customImage ?? null,
      time: habit?.time,
      date: normalizedDate,
      dateKey,
      schedule: restartScheduleAt({
        effectiveFrom: dateKey,
        repeat,
        time: habit?.time ?? null,
      }),
      completedDates: {},
      subtasks: convertSubtasks(habit?.subtasks ?? []),
      repeat,
      reminder: habit?.reminder,
      tag: habit?.tag,
      tagLabel: habit?.tagLabel,
      type: habit?.type ?? 'default',
      quantum: habit?.type === 'quantum' ? habit?.quantum : null,
      profileLocked: false,
      notificationIds: [],
      notificationId: null,
      notificationScheduleMode: null,
    });
    setTasks((previous) => [...previous, newTask]);
    void refreshTaskReminder(newTask, null, { notifyOnFailure: true });
    setSelectedDate(normalizedDate);
    triggerImpact(Haptics.ImpactFeedbackStyle.Light);
    appendHistoryEntry('task_created', {
      taskId: newTask.id,
      title,
      dateKey: newTask.dateKey,
    });
  }, [appendHistoryEntry, convertSubtasks, getUniqueTitle, refreshTaskReminder]);


  const handleUpdateHabit = useCallback(
    (taskId, habit) => {
      const normalizedDate = habit?.startDate ? new Date(habit.startDate) : null;
      if (normalizedDate) {
        normalizedDate.setHours(0, 0, 0, 0);
      }
      const existingTask = tasks.find((task) => task.id === taskId);
      if (!existingTask) {
        return;
      }
      const nextTitle = habit?.title
        ? getUniqueTitle(habit.title, taskId)
        : existingTask?.title ?? t.common.untitledTask;
      const nextDate = normalizedDate ? new Date(normalizedDate) : new Date(existingTask.date);
      nextDate.setHours(0, 0, 0, 0);
      const nextType = habit?.type ?? existingTask.type;
      const nextQuantum = habit?.quantum ?? existingTask.quantum;
      const {
        completedDates: nextCompletedDates,
        quantum: mergedQuantum,
      } = reconcileTaskProgressOnEdit(existingTask, nextType, nextQuantum);
      const nextSubtasks = convertSubtasks(habit?.subtaskEntries ?? habit?.subtasks ?? [], existingTask.subtasks ?? []);
      const nextDateKey = getDateKey(nextDate);
      const nextRepeat = normalizeRepeatConfig(habit?.repeat ?? existingTask.repeat);
      const nextTime = habit?.time ?? null;
      // Mudar o agendamento passa a valer de hoje em diante: o que já foi
      // agendado sob a regra antiga continua descrito por ela, então gráfico,
      // taxa de conclusão e sequência não mudam retroativamente.
      //
      // Mover a data de início é outra intenção: redefine quando a tarefa
      // começa, e as versões anteriores deixam de descrever qualquer dia real.
      const nextSchedule =
        nextDateKey === existingTask.dateKey
          ? appendScheduleVersion(existingTask, {
              effectiveFrom: todayKey,
              repeat: nextRepeat,
              time: nextTime,
            })
          : restartScheduleAt({
              effectiveFrom: nextDateKey,
              repeat: nextRepeat,
              time: nextTime,
            });
      setTasks((previous) =>
        previous.map((task) => {
          if (task.id !== taskId) {
            return task;
          }
          return preserveTaskDefinitionOnEdit(task, withScheduleMirror({
            ...task,
            schedule: nextSchedule,
            title: nextTitle,
            color: habit?.color ?? task.color,
            emoji: habit?.emoji ?? task.emoji,
            // O sheet sempre envia customImage (null = usuário removeu a imagem);
            // não usar o valor antigo como fallback, senão remover não funciona.
            customImage: habit?.customImage ?? null,
            time: habit?.time,
            subtasks: nextSubtasks,
            repeat: normalizeRepeatConfig(habit?.repeat ?? task.repeat),
            reminder: habit?.reminder,
            tag: habit?.tag,
            tagLabel: habit?.tagLabel,
            type: nextType,
            typeLabel: undefined,
            completedDates: nextCompletedDates,
            quantum: mergedQuantum,
            date: nextDate,
            dateKey: getDateKey(nextDate),
            profileLocked: task.profileLocked ?? false,
            notificationIds: [],
            notificationId: null,
            notificationScheduleMode: null,
          }), todayKey);
        })
      );
      if (existingTask) {
        const updatedTask = preserveTaskDefinitionOnEdit(existingTask, withScheduleMirror({
          ...existingTask,
          schedule: nextSchedule,
          title: nextTitle,
          color: habit?.color ?? existingTask.color,
          emoji: habit?.emoji ?? existingTask.emoji,
          customImage: habit?.customImage ?? null,
          time: habit?.time,
          subtasks: nextSubtasks,
          repeat: normalizeRepeatConfig(habit?.repeat ?? existingTask.repeat),
          reminder: habit?.reminder,
          tag: habit?.tag,
          tagLabel: habit?.tagLabel,
          type: nextType,
          typeLabel: undefined,
          completedDates: nextCompletedDates,
          quantum: mergedQuantum,
          date: nextDate,
          dateKey: getDateKey(nextDate),
          profileLocked: existingTask.profileLocked ?? false,
          notificationIds: [],
          notificationId: null,
          notificationScheduleMode: null,
        }), todayKey);
        void refreshTaskReminder(updatedTask, existingTask, { notifyOnFailure: true });
        appendHistoryEntry('task_updated', {
          taskId,
          title: nextTitle,
          dateKey: todayKey,
          definitionRecord: updatedTask.definitionRecords.length > (existingTask.definitionRecords?.length ?? 0)
            ? updatedTask.definitionRecord : null,
        });
      }
      triggerImpact(Haptics.ImpactFeedbackStyle.Light);
      if (normalizedDate && nextDateKey !== existingTask.dateKey) {
        setSelectedDate(normalizedDate);
      }
    },
    [
      appendHistoryEntry,
      convertSubtasks,
      getUniqueTitle,
      refreshTaskReminder,
      t.common.untitledTask,
      tasks,
      todayKey,
    ]
  );

  const handleToggleSubtask = useCallback(
    (taskId, subtaskId) => {
      triggerSelection();
      const targetTask = tasks.find((task) => task.id === taskId);
      const targetDateKey =
        selectedDateKey ??
        targetTask?.dateKey ??
        (targetTask?.date ? getDateKey(targetTask.date) : null);
      const targetSubtask = getTaskForDate(targetTask, targetDateKey)?.subtasks?.find((item) => item.id === subtaskId);
      const wasCompleted = targetSubtask
        ? getSubtaskCompletionStatus(targetSubtask, targetDateKey)
        : false;
      setTasks((previous) =>
        previous.map((task) => {
          if (task.id !== taskId) {
            return task;
          }
          return updateTaskForDate(task, targetDateKey, (datedTask) => ({
            ...datedTask,
            subtasks: (datedTask.subtasks ?? []).map((subtask) => {
              if (subtask.id !== subtaskId) {
                return subtask;
              }
              const completedDates = { ...(subtask.completedDates ?? {}) };
              const isCompletedForDate = getSubtaskCompletionStatus(subtask, targetDateKey);
              if (isCompletedForDate) {
                delete completedDates[targetDateKey];
              } else if (targetDateKey) {
                completedDates[targetDateKey] = true;
              }
              return {
                ...subtask,
                completedDates,
              };
            }),
          }));
        })
      );
      appendHistoryEntry('subtask_completion_toggled', createTaskHistoryDetails(targetTask, {
        subtaskId,
        subtaskTitle: targetSubtask?.title,
        dateKey: targetDateKey,
        completed: !wasCompleted,
      }));
    },
    [appendHistoryEntry, selectedDateKey, tasks]
  );

  const handleSaveNote = useCallback((content, dateKey) => {
    if (loadFailuresRef.current.notes) {
      showDataProtectionAlert();
      return false;
    }
    const targetTask = content.source === 'task'
      ? tasks.find((task) => String(task.id) === String(content.taskId)) : null;
    const original = notes.find((note) => note.id === content.id);
    if (content.source === 'task' && !targetTask && String(original?.taskId) !== String(content.taskId)) return false;
    const result = saveNoteFromEditor(notes, {
      ...content, taskTitle: targetTask?.title ?? original?.taskTitle,
    }, { dateKey });
    if (result.error) {
      Alert.alert(t.notes.chooseSource, t.notes.sourceConflict);
      return false;
    }
    setNotes(result.notes);
    return true;
  }, [notes, tasks, showDataProtectionAlert, t.notes]);

  const handleToggleNotePinned = useCallback((note) => {
    if (loadFailuresRef.current.notes) {
      showDataProtectionAlert();
      return false;
    }
    setNotes((current) => current.map((item) =>
      item.id === note.id
        ? { ...item, pinned: item.pinned !== true, updatedAt: new Date().toISOString() }
        : item
    ));
    triggerSelection();
    return true;
  }, [showDataProtectionAlert]);

  const handleDeleteNote = useCallback(
    (noteId) => {
      if (loadFailuresRef.current.notes) {
        showDataProtectionAlert();
        return false;
      }
      setNotes((previous) => removeNote(previous, noteId));
      triggerSelection();
      return true;
    },
    [showDataProtectionAlert]
  );

  const openHabitSheet = useCallback((mode, task = null) => {
    dismissFabMenuImmediately();
    setHabitSheetMode(mode);
    setHabitSheetInitialTask(task);
    setIsHabitSheetOpen(true);
  }, [dismissFabMenuImmediately]);

  // Handlers estáveis dos cards (recebem a task de volta como argumento):
  // referências fixas + cache de identidade das tasks = React.memo efetivo,
  // só o card tocado re-renderiza ao completar/ajustar.
  const handleCardPress = useCallback((task) => setActiveTaskId(task.id), []);
  const [lastFocusAction, setLastFocusAction] = useState(null);
  useEffect(() => {
    if (!lastFocusAction) return undefined;
    const timer = setTimeout(() => setLastFocusAction(null), 6000);
    return () => clearTimeout(timer);
  }, [lastFocusAction]);
  const undoRow = lastFocusAction && activeTab === 'today' && todayMode !== 'all' &&
    lastFocusAction.date === selectedDateKey && visibleTasksWithStats.find(row =>
      getTaskListKey(row) === lastFocusAction.key && row.completed);
  const handleCardToggle = useCallback(
    (task) => {
      if (todayMode !== 'all' && !task.completed) {
        setLastFocusAction({ key: getTaskListKey(task), date: selectedDateKey });
      }
      handleToggleTaskCompletion(
        task.id,
        selectedDateKey,
        getTaskOccurrenceKey(task, selectedDateKey)
      );
    },
    [handleToggleTaskCompletion, selectedDateKey, todayMode]
  );
  const handleCardQuantumDelta = useCallback(
    (task, direction, amount) =>
      applyQuantumDelta(
        task.id,
        direction,
        amount,
        getTaskOccurrenceKey(task, selectedDateKey)
      ),
    [applyQuantumDelta, selectedDateKey]
  );
  const handleCardCopy = useCallback(
    (task) => {
      openHabitSheet('copy', {
        ...task,
        title: `${task.title} 1`,
        subtasks: task.subtasks?.map((subtask) => subtask.title) ?? [],
        startDate: task.date,
      });
    },
    [openHabitSheet]
  );
  // Swipe na aba Hoje arquiva (não exclui): reversível pelo snackbar ou
  // pela aba Arquivadas de "Suas tarefas".
  const handleCardArchive = useCallback(
    (task) => {
      if (task.profileLocked) {
        return;
      }
      handleArchiveProfileTasks([task.id]);
      if (taskArchiveUndoTimeoutRef.current) {
        clearTimeout(taskArchiveUndoTimeoutRef.current);
      }
      setPendingTaskArchive({ taskId: task.id, title: task.title });
      taskArchiveUndoTimeoutRef.current = setTimeout(() => {
        setPendingTaskArchive((current) =>
          current?.taskId === task.id ? null : current
        );
        taskArchiveUndoTimeoutRef.current = null;
      }, TASK_DELETE_UNDO_DURATION_MS);
    },
    [handleArchiveProfileTasks]
  );
  const handleUndoTaskArchive = useCallback(() => {
    if (!pendingTaskArchive) {
      return;
    }
    if (taskArchiveUndoTimeoutRef.current) {
      clearTimeout(taskArchiveUndoTimeoutRef.current);
      taskArchiveUndoTimeoutRef.current = null;
    }
    handleUnarchiveProfileTasks([pendingTaskArchive.taskId]);
    setPendingTaskArchive(null);
  }, [handleUnarchiveProfileTasks, pendingTaskArchive]);
  const handleCardEdit = useCallback(
    (task) => {
      openHabitSheet('edit', {
        ...task,
        startDate: task.date,
        subtasks: task.subtasks ?? [],
      });
    },
    [openHabitSheet]
  );

  const renderTodayTask = useCallback(
    ({ item: task }) => (
      <SwipeableTaskCard
        task={task}
        backgroundColor={task.backgroundColor}
        borderColor={task.borderColor}
        dateKey={selectedDateKey}
        occurrenceKey={getTaskOccurrenceKey(task, selectedDateKey)}
        totalSubtasks={task.totalSubtasks}
        completedSubtasks={task.completedSubtasks}
        onPress={handleCardPress}
        onToggleCompletion={handleCardToggle}
        onQuantumDelta={handleCardQuantumDelta}
        onCopy={handleCardCopy}
        onArchive={handleCardArchive}
        language={language}
        compact={compactCards}
        isVisible={activeTab === 'today' && !!visibleKeys?.has(getTaskListKey(task))}
        reduceMotion={prefersReducedMotion}
        onEdit={handleCardEdit}
      />
    ),
    [
      activeTab,
      compactCards,
      visibleKeys,
      handleCardArchive,
      handleCardCopy,
      handleCardEdit,
      handleCardPress,
      handleCardQuantumDelta,
      handleCardToggle,
      language,
      prefersReducedMotion,
      selectedDateKey,
    ]
  );
  const renderTodayCell = useCallback(
    ({ children, index, item, onFocusCapture, onLayout, style }) => (
      <Animated.View
        onFocusCapture={onFocusCapture}
        // Os dois buffers offscreen rasterizam a celula no tamanho dela e
        // cortam a sombra que sai pelas laterais ("paredes" ao lado dos
        // cards). So valem durante o fade da troca de dia, em que evitam
        // que os filhos do card desbotem separados.
        needsOffscreenAlphaCompositing={isTodayPageTransitioning}
        renderToHardwareTextureAndroid={isTodayPageTransitioning}
        onLayout={(event) => {
          onLayout?.(event);
          handleTaskLayout(getTaskListKey(item), index, event);
        }}
        style={[
          style,
          styles.todayTaskCell,
          index === 0 && styles.todayFirstTask,
          {
            // Durante a troca de ordem, cards incompletos ficam acima do card
            // concluído que está descendo. Evita o efeito de duas superfícies
            // disputando o mesmo plano enquanto os layouts se cruzam.
            zIndex: item.completed ? 0 : 1,
            opacity: todayContentOpacity,
            transform: [
              { translateX: todayContentTranslateX },
              { translateY: getTaskTranslateY(getTaskListKey(item)) },
            ],
          },
        ]}
      >
        {children}
      </Animated.View>
    ),
    [
      getTaskTranslateY,
      handleTaskLayout,
      isTodayPageTransitioning,
      todayContentOpacity,
      todayContentTranslateX,
    ]
  );

  const renderProfileFilterChip = useCallback(
    ({ item }) => {
      if (item === PROFILE_FILTER_MORE_ITEM) {
        return (
          <TouchableOpacity
            style={styles.profileFilterChip}
            onPress={() => setProfileFilterSheetOpen(true)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={t.profile.filterMoreAccessibility}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color="#3c2ba7" />
          </TouchableOpacity>
        );
      }
      const isOverall = item === PROFILE_OVERALL_FILTER_ITEM;
      const isSelected = isOverall ? !profileFilterTask : item.id === profileFilterId;
      const label = isOverall
        ? t.profile.overallSeries
        : item.customImage
          ? item.title
          : `${item.emoji ? `${item.emoji} ` : ''}${item.title}`;

      return (
        <TouchableOpacity
          style={[
            styles.profileFilterChip,
            isSelected && styles.profileFilterChipSelected,
          ]}
          onPress={() => setProfileFilterId(isSelected || isOverall ? null : item.id)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: isSelected }}
        >
          {!isOverall && item.customImage ? (
            <Image source={{ uri: item.customImage }} style={styles.profileFilterChipImage} />
          ) : null}
          <Text
            style={[
              styles.profileFilterChipText,
              isSelected && styles.profileFilterChipTextSelected,
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </TouchableOpacity>
      );
    },
    [
      profileFilterId,
      profileFilterTask,
      t.profile.filterMoreAccessibility,
      t.profile.overallSeries,
    ]
  );

  const closeTaskDetail = useCallback(() => {
    setActiveTaskId(null);
  }, []);

  useEffect(() => {
    if (activeTaskId && !tasks.some((task) => task.id === activeTaskId)) {
      setActiveTaskId(null);
    }
  }, [activeTaskId, tasks]);

  useEffect(() => {
    if (!isFabOpen || Platform.OS !== 'android') {
      return undefined;
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeFabMenu();
      return true;
    });

    return () => {
      subscription.remove();
    };
  }, [closeFabMenu, isFabOpen]);

  useEffect(() => {
    if (!isFabMenuMounted) {
      overlayOpacity.setValue(0);
      actionsScale.setValue(0.85);
      actionsOpacity.setValue(0);
      actionsTranslateY.setValue(12);
      return;
    }

    if (isFabOpen) {
      Animated.parallel([
        Animated.timing(overlayOpacity, {
          toValue: 1,
          duration: 160,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(actionsScale, {
          toValue: 1,
          damping: 18,
          stiffness: 180,
          mass: 0.9,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(actionsOpacity, {
          toValue: 1,
          duration: 160,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(actionsTranslateY, {
          toValue: 0,
          duration: 160,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(overlayOpacity, {
          toValue: 0,
          duration: 150,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(actionsOpacity, {
          toValue: 0,
          duration: 150,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(actionsTranslateY, {
          toValue: 12,
          duration: 150,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(actionsScale, {
          toValue: 0.85,
          duration: 150,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start(({ finished }) => {
        if (finished && !isFabOpen) {
          setIsFabMenuMounted(false);
        }
      });
    }
  }, [actionsOpacity, actionsScale, actionsTranslateY, isFabMenuMounted, isFabOpen, overlayOpacity]);

  const renderTabButton = ({ key, label, icon }) => {
    const isActive = activeTab === key;
    return (
      <TouchableOpacity
        key={key}
        style={[
          styles.tabButton,
          !isBottomBarLargeText &&
            (key === 'calendar' || key === 'discover') &&
            styles.tabButtonWide,
          dynamicStyles.tabButton,
        ]}
        onPress={() => handleChangeTab(key)}
        accessibilityRole="tab"
        accessibilityLabel={t.common.tabAccessibility.replace('{label}', label)}
        accessibilityState={{ selected: isActive, disabled: isFabOpen }}
        disabled={isFabOpen}
      >
        <Ionicons
          name={isActive ? icon.replace('-outline', '') : icon}
          size={iconSize}
          color={isActive ? styles.activeColor.color : styles.inactiveColor.color}
        />
        <Text
          numberOfLines={isBottomBarLargeText ? 2 : 1}
          maxFontSizeMultiplier={2}
          style={[
            styles.tabLabel,
            dynamicStyles.tabLabel,
            isActive ? styles.activeColor : styles.inactiveColor,
          ]}
        >
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  const selectedDayProgressPercent =
    scorableTasksForSelectedDate.length > 0
      ? Math.round((completedTaskCount / scorableTasksForSelectedDate.length) * 100)
      : 0;
  const displayedTodayDateKey = pendingTodayDateKey ?? selectedDateKey;
  const todayPageTransitionStyle = {
    opacity: todayPageOpacity,
    transform: [{ translateX: todayPageTranslateX }],
  };
  const todayContentTransitionStyle = {
    opacity: todayContentOpacity,
    transform: [{ translateX: todayContentTranslateX }],
  };
  const isNotesPageOpen = activeTab === 'discover' && isNotesOpen;

  return (
    <View
      style={[
        styles.appFrame,
        {
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <StatusBar
        barStyle="dark-content"
        backgroundColor={isNotesPageOpen ? '#ffffff' : '#f6f6fb'}
        translucent={false}
      />

      <ConfettiOverlay
        key={confettiKey}
        visible={showConfetti}
        onComplete={handleConfettiComplete}
      />

      <View style={styles.container}>
        <View
          style={[
            styles.content,
            dynamicStyles.content,
            activeTab === 'calendar' && { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
            // Ver styles.todayContent: o recuo lateral da agenda vai no conteúdo.
            activeTab === 'today' && { paddingHorizontal: 0 },
            activeTab === 'profile' && { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, alignItems: 'center', justifyContent: 'center' },
          ]}
          importantForAccessibility={isFabOpen ? 'no-hide-descendants' : 'auto'}
        >
          {activeTab === 'today' ? (
            <FlatList
              data={todayRows}
              onViewableItemsChanged={onViewableItemsChanged}
              renderItem={renderTodayTask}
              CellRendererComponent={renderTodayCell}
              keyExtractor={(task) => getTaskListKey(task)}
              contentContainerStyle={[
                styles.todayContent,
                !isSelectedToday && styles.todayContentWithTemporalAction,
              ]}
              showsVerticalScrollIndicator={false}
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              updateCellsBatchingPeriod={16}
              windowSize={5}
              removeClippedSubviews={false}
              ListHeaderComponent={
                <>
              <Animated.View style={[styles.todayHeader, todayPageTransitionStyle, compactCards && { marginBottom: 10 }]}>
                <Text style={styles.todayDateEyebrow}>{selectedDateEyebrow}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.todayTitle, { flexShrink: 1 }]}>{selectedDateLabel}</Text>
                  {compactCards && scorableTasksForSelectedDate.length > 0 && (
                    <Text style={styles.todayProgressPctInProgress} accessibilityLabel={t.today.completedProgress
                      .replace('{completed}', String(completedTaskCount))
                      .replace('{total}', String(scorableTasksForSelectedDate.length))}>
                      {completedTaskCount}/{scorableTasksForSelectedDate.length} · {selectedDayProgressPercent}%
                    </Text>
                  )}
                </View>
                {scorableTasksForSelectedDate.length > 0 && (
                  <>
                    {!compactCards && <View style={styles.todayProgressRow}>
                      <Text
                        style={[
                          styles.todaySubtitle,
                          allTasksCompletedForSelectedDay
                            ? styles.todaySubtitleSuccess
                            : styles.todaySubtitleInProgress,
                        ]}
                      >
                        {allTasksCompletedForSelectedDay
                          ? t.today.allTasksCompleted
                          : t.today.completedProgress
                              .replace('{completed}', String(completedTaskCount))
                              .replace('{total}', String(scorableTasksForSelectedDate.length))}
                      </Text>
                      <Text
                        style={[
                          styles.todayProgressPct,
                          allTasksCompletedForSelectedDay
                            ? styles.todaySubtitleSuccess
                            : styles.todayProgressPctInProgress,
                        ]}
                      >
                        {selectedDayProgressPercent}%
                      </Text>
                    </View>}
                    <View style={styles.todayProgressTrack}>
                      <View
                        style={[
                          styles.todayProgressFill,
                          allTasksCompletedForSelectedDay && styles.todayProgressFillComplete,
                          { width: `${selectedDayProgressPercent}%` },
                        ]}
                      />
                    </View>
                  </>
                )}
              </Animated.View>

              <View style={styles.daySelector}>
                <FlatList
                  ref={todayDayStripRef}
                  horizontal
                  data={weekDays}
                  renderItem={({ item: day }) => {
                    const isSelected = day.key === displayedTodayDateKey;
                    const isToday = day.key === todayKey;
                    const dayContainerStyles = [styles.dayNumber];
                    const dayTextStyles = [styles.dayNumberText];
                    if (day.allCompleted) {
                      dayContainerStyles.push(styles.dayNumberCompleted);
                      dayTextStyles.push(styles.dayNumberTextCompleted);
                    }
                    if (isSelected) {
                      dayContainerStyles.push(styles.dayNumberSelected);
                      dayTextStyles.push(styles.dayNumberTextSelected);
                    }
                    const indicatorStyles = [styles.todayIndicator];
                    if (isSelected) {
                      indicatorStyles.push(styles.todayIndicatorOnSelected);
                    }
                    return (
                      <Pressable
                        style={[styles.dayItem, { width: todayDayItemWidth }]}
                        onPress={() => handleSelectDate(day.date)}
                        disabled={isTodayPageTransitioning}
                        accessibilityRole="button"
                        accessibilityLabel={day.accessibilityLabel}
                        accessibilityState={{
                          selected: isSelected,
                          disabled: isTodayPageTransitioning,
                        }}
                      >
                        <Text style={[styles.dayLabel, isSelected && styles.dayLabelSelected]}>
                          {day.label}
                        </Text>
                        <View style={dayContainerStyles}>
                          <Text style={dayTextStyles}>{day.dayNumber}</Text>
                          {isToday && <View style={indicatorStyles} />}
                        </View>
                      </Pressable>
                    );
                  }}
                  keyExtractor={(day) => day.key}
                  extraData={`${displayedTodayDateKey}:${isTodayPageTransitioning}`}
                  initialScrollIndex={selectedDateWindowIndex - TODAY_VISIBLE_DATE_RADIUS}
                  getItemLayout={(_, index) => ({
                    length: todayDayItemWidth,
                    offset: todayDayItemWidth * index,
                    index,
                  })}
                  scrollEnabled={false}
                  showsHorizontalScrollIndicator={false}
                  initialNumToRender={9}
                  maxToRenderPerBatch={9}
                  windowSize={3}
                  removeClippedSubviews={Platform.OS === 'android'}
                  style={styles.daySelectorList}
                />
              </View>

              {tagOptions.length > 0 && (
                <Animated.View
                  style={[styles.tagFilterContainer, todayPageTransitionStyle]}
                >
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.tagFilterScroll}
                  >
                    <Pressable
                      key="all"
                      style={[
                        styles.tagPill,
                        selectedTagFilter === 'all' && styles.tagPillSelected,
                      ]}
                      onPress={() => {
                        if (selectedTagFilter !== 'all') {
                          handleSelectTagFilter('all');
                        }
                      }}
                      disabled={isTodayPageTransitioning}
                      accessibilityRole="button"
                      accessibilityLabel={t.today.showAllTags}
                      accessibilityState={{
                        selected: selectedTagFilter === 'all',
                        disabled: isTodayPageTransitioning,
                      }}
                    >
                      <Text
                        style={[
                          styles.tagPillText,
                          selectedTagFilter === 'all' && styles.tagPillTextSelected,
                        ]}
                      >
                        {t.common.all}
                      </Text>
                    </Pressable>
                    {tagOptions.map((option) => {
                      const isSelected = selectedTagFilter === option.key;
                      return (
                        <Pressable
                          key={option.key}
                          style={[styles.tagPill, isSelected && styles.tagPillSelected]}
                          onPress={() => {
                            if (!isSelected) {
                              handleSelectTagFilter(option.key);
                            }
                          }}
                          disabled={isTodayPageTransitioning}
                          accessibilityRole="button"
                          accessibilityLabel={t.today.showTasksTagged.replace('{tag}', option.label)}
                          accessibilityState={{
                            selected: isSelected,
                            disabled: isTodayPageTransitioning,
                          }}
                        >
                          <Text
                            style={[styles.tagPillText, isSelected && styles.tagPillTextSelected]}
                            numberOfLines={1}
                          >
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </Animated.View>
              )}
                <TodayModes language={language} mode={todayMode} onMode={setTodayMode}
                  compact={compactCards} onCompact={() => updateUserSettings({ compactCards: !compactCards })} />
                </>
              }
              ListEmptyComponent={
                <Animated.View style={[styles.tasksSection, todayContentTransitionStyle]}>
                  <View style={styles.emptyStateContainer}>
                    <View
                      style={[styles.emptyStateIllustration, dynamicStyles.emptyStateIllustration]}
                      accessible
                      accessibilityRole="image"
                      accessibilityLabel={t.today.emptyIllustration}
                    >
                      <Ionicons name="calendar-clear-outline" size={emptyStateIconSize} color="#3c2ba7" />
                    </View>
                    <Text style={styles.emptyState}>
                      {visibleTasksWithStats.length ? (language === 'pt' ? 'Nenhuma pendência nesta seleção.' : 'Nothing pending in this selection.') : selectedTagFilter === 'all' ? t.today.emptyDay : t.today.emptyDayTag}
                    </Text>
                  </View>
                </Animated.View>
              }
            />
          ) : activeTab === 'calendar' ? null : activeTab === 'profile' ? (
             <ScrollView
               style={{ flex: 1 }}
               contentContainerStyle={styles.profileScrollContent}
               showsVerticalScrollIndicator={false}
             >
                {/* Cabeçalho compacto: título + data e atalho pras configurações */}
                <View style={[styles.profileHeaderRow, { width: profileContentWidth }]}>
                  <View>
                    <Text style={styles.todayDateEyebrow}>
                      {today
                        .toLocaleDateString(language === 'pt' ? 'pt-BR' : 'en-US', {
                          day: 'numeric',
                          month: 'long',
                        })
                        .toUpperCase()}
                    </Text>
                    <Text style={styles.profileHeaderTitle}>{t.tabs.profile}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.profileSettingsButton}
                    onPress={() => setSettingsOpen(true)}
                    hitSlop={8}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={t.profile.settings}
                  >
                    <Ionicons name="settings-outline" size={20} color="#1a1a2e" />
                  </TouchableOpacity>
                </View>

                {/* Filtro: geral ou um hábito específico — alimenta gráfico e stats */}
                {tasks.length > 0 ? (
                  <FlatList
                    horizontal
                    data={profileFilterItems}
                    renderItem={renderProfileFilterChip}
                    keyExtractor={(item) =>
                      item === PROFILE_OVERALL_FILTER_ITEM
                        ? 'overall'
                        : item === PROFILE_FILTER_MORE_ITEM
                          ? 'more'
                          : `task:${item.id}`
                    }
                    showsHorizontalScrollIndicator={false}
                    style={styles.profileChipsScroll}
                    contentContainerStyle={styles.profileChipsContent}
                    initialNumToRender={8}
                    maxToRenderPerBatch={8}
                    windowSize={5}
                    removeClippedSubviews={Platform.OS === 'android'}
                  />
                ) : null}

                <View style={[styles.profileBody, { width: profileContentWidth }]}>
                <PerformanceChart
                  tasks={tasks}
                  language={language}
                  selectedTask={profileFilterTask}
                />

                <View style={styles.profileStatsSection}>
                  <Text style={styles.profileStatsTitle}>{t.profile.stats}</Text>
                  <View style={styles.profileStatsGrid}>
                    <View style={styles.profileStatCard}>
                      <View style={styles.profileStatHeaderRow}>
                        <Text style={styles.profileStatLabel}>{t.profile.totalDays}</Text>
                        <Ionicons name="calendar-outline" size={14} color="#625f79" />
                      </View>
                      <View style={styles.profileStatValueRow}>
                        <Text style={styles.profileStatValue}>{profileStats.totalDays}</Text>
                        <Text style={styles.profileStatUnit}>{totalDaysUnit}</Text>
                      </View>
                    </View>
                    <View style={styles.profileStatCard}>
                      <View style={styles.profileStatHeaderRow}>
                        <Text style={styles.profileStatLabel}>
                          {profileFilterTask ? t.profile.completions : t.profile.committedHabits}
                        </Text>
                        <Ionicons
                          name={profileFilterTask ? 'checkmark-done-outline' : 'list-outline'}
                          size={14}
                          color="#625f79"
                        />
                      </View>
                      <View style={styles.profileStatValueRow}>
                        <Text style={styles.profileStatValue}>
                          {profileFilterTask ? profileStats.completions : profileStats.committedHabits}
                        </Text>
                        {!profileFilterTask ? (
                          <Text style={styles.profileStatUnit}>{habitsUnit}</Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={styles.profileStatCard}>
                      <View style={styles.profileStatHeaderRow}>
                        <Text style={styles.profileStatLabel}>{t.profile.currentStreak}</Text>
                        <StreakFlame streak={profileStats.currentStreak} size={16} animated={profileStats.currentStreak > 0} />
                      </View>
                      <View style={styles.profileStatValueRow}>
                        <Text style={styles.profileStatValue}>{profileStats.currentStreak}</Text>
                        <Text style={styles.profileStatUnit}>{currentStreakUnit}</Text>
                      </View>
                    </View>
                    <View style={styles.profileStatCard}>
                      <View style={styles.profileStatHeaderRow}>
                        <Text style={styles.profileStatLabel}>{t.profile.bestStreak}</Text>
                        <Ionicons name="trophy-outline" size={14} color="#625f79" />
                      </View>
                      <View style={styles.profileStatValueRow}>
                        <Text style={styles.profileStatValue}>{profileStats.bestStreak}</Text>
                        <Text style={styles.profileStatUnit}>{bestStreakUnit}</Text>
                      </View>
                    </View>
                  </View>
                  {profileStats.isStreakRangeLimited ? (
                    <Text style={styles.profileStatsRangeHint}>
                      {t.profile.streakWindowHint}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.profileMoodSection}>
                  <Text style={styles.profileStatsTitle}>{t.profile.moodWeek}</Text>
                  <View style={styles.profileMoodRow}>
                    {weekMoodDays.map((day) => (
                      <TouchableOpacity
                        key={day.key}
                        style={styles.profileMoodCell}
                        onPress={() => handleEditReflectionForDate(day.key)}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.profileMoodDayLabel}>{day.label}</Text>
                        <View
                          style={[
                            styles.profileMoodEmojiCircle,
                            day.isToday && styles.profileMoodEmojiCircleToday,
                          ]}
                        >
                          {day.image ? (
                            <Image
                              source={{ uri: day.image }}
                              style={styles.profileMoodImage}
                            />
                          ) : day.emoji ? (
                            <Text style={styles.profileMoodEmoji}>{day.emoji}</Text>
                          ) : (
                            <Ionicons name="add" size={16} color="#c1bdd8" />
                          )}
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.profileSummaryActionCard}
                  onPress={() => setLocalSummaryOpen(true)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={t.localSummary.open}
                  accessibilityHint={t.localSummary.openHint}
                >
                  <View style={styles.profileSummaryActionIcon}>
                    <Ionicons name="reader-outline" size={22} color="#3c2ba7" />
                  </View>
                  <View style={styles.profileSummaryActionText}>
                    <Text style={styles.profileSummaryActionTitle}>
                      {t.localSummary.open}
                    </Text>
                    <Text style={styles.profileSummaryActionHint}>
                      {t.localSummary.openHint}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color="#9693a8" />
                </TouchableOpacity>

                {/* Ações rápidas: cards leves em vez de botões roxos empilhados */}
                <View style={styles.profileActionsRow}>
                  <TouchableOpacity
                    style={styles.profileActionCard}
                    onPress={handleOpenProfileTasks}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="list-outline" size={20} color="#3c2ba7" />
                    <Text style={styles.profileActionText}>{t.profile.openTasks}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.profileActionCard}
                    onPress={() => setActivityOpen(true)}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="time-outline" size={20} color="#3c2ba7" />
                    <Text style={styles.profileActionText}>{t.profile.activity}</Text>
                  </TouchableOpacity>
                </View>
                </View>
             </ScrollView>
          ) : (
            <DiscoverScreen
              language={language}
              onOpenNotes={() => setIsNotesOpen(true)}
              onOpenMetrics={() => setIsMetricsOpen(true)}
              onReview={() => setLocalSummaryOpen(true)}
              onReflect={() => handleEditReflectionForDate(todayKey)}
              hasReflection={!isDiaryPrivacyEnabled && !!dayMoods?.[todayKey]}
              widgetCount={userSettings.discoverMetrics?.widgets?.length ?? 0}
            />
          )}
          {isCalendarTabActive ? (
            <View
              key="calendar-tab"
              style={{ flex: 1, width: '100%' }}
            >
              {/* Seletor Calendário/Feed: pílula centralizada no topo */}
              <View style={styles.calendarViewSwitcherWrapper}>
                <View style={styles.calendarViewSwitcher} accessibilityRole="tablist">
                  {[
                    { key: 'calendar', label: t.calendar.viewCalendar, icon: 'calendar-clear' },
                    { key: 'feed', label: t.calendar.viewFeed, icon: 'newspaper' },
                  ].map((segment) => {
                    const isActive = calendarViewMode === segment.key;
                    return (
                      <Pressable
                        key={segment.key}
                        style={[
                          styles.calendarViewSwitcherSegment,
                          isActive && styles.calendarViewSwitcherSegmentActive,
                        ]}
                        onPress={() => handleSelectCalendarViewMode(segment.key)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: isActive }}
                      >
                        <Ionicons
                          name={isActive ? segment.icon : `${segment.icon}-outline`}
                          size={14}
                          color={isActive ? '#ffffff' : '#59636f'}
                        />
                        <Text
                          style={[
                            styles.calendarViewSwitcherText,
                            isActive && styles.calendarViewSwitcherTextActive,
                          ]}
                        >
                          {segment.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* display:none preserva a posição de scroll ao alternar */}
              <View
                style={[{ flex: 1 }, calendarViewMode !== 'calendar' && { display: 'none' }]}
                pointerEvents={calendarViewMode === 'calendar' ? 'auto' : 'none'}
                importantForAccessibility={
                  calendarViewMode === 'calendar' ? 'auto' : 'no-hide-descendants'
                }
              >
                <View style={styles.calendarStickyHeaderSlot}>
                  {!isHabitSheetOpen ? (
                    <StickyMonthHeader
                      date={visibleCalendarDate}
                      customImages={customMonthImages}
                      language={language}
                      animateImage={canAnimateCalendarSurface}
                      reduceMotion={prefersReducedMotion}
                    />
                  ) : null}
                </View>

                {/* Montar escondida faz a lista perder o salto inicial: só entra visível. */}
                {calendarViewMode === 'calendar' || hasShownCalendarList ? (
                  <FlatList
                    ref={calendarListRef}
                    data={calendarMonths}
                    renderItem={renderCalendarMonth}
                    extraData={animatedCalendarMonthIds}
                    keyExtractor={(item) => item.id.toString()}
                    showsVerticalScrollIndicator={false}
                    removeClippedSubviews={Platform.OS === 'android'}
                    maxToRenderPerBatch={2}
                    windowSize={3}
                    initialScrollIndex={initialCalendarIndex !== -1 ? initialCalendarIndex : 12}
                    initialNumToRender={2}
                    updateCellsBatchingPeriod={16}
                    onScroll={handleCalendarScroll}
                    scrollEventThrottle={48}
                    getItemLayout={getItemLayout}
                    onScrollToIndexFailed={handleCalendarScrollToIndexFailed}
                    contentContainerStyle={[
                      styles.calendarListContent,
                      {
                        paddingTop: 0,
                        paddingBottom: isCompact ? 56 : 72,
                        paddingHorizontal: 0,
                      },
                    ]}
                    onEndReached={loadMoreCalendarMonths}
                    onEndReachedThreshold={0.5}
                  />
                ) : null}
              </View>

              {hasMountedFeed ? (
                <View
                  style={[{ flex: 1 }, calendarViewMode !== 'feed' && { display: 'none' }]}
                  pointerEvents={calendarViewMode === 'feed' ? 'auto' : 'none'}
                  importantForAccessibility={
                    calendarViewMode === 'feed' ? 'auto' : 'no-hide-descendants'
                  }
                >
                  <ReflectionFeed
                    dayMoods={dayMoods}
                    moodAppearance={moodAppearance}
                    language={language}
                    todayKey={todayKey}
                    onOpenDay={handleOpenFeedDay}
                    onEditReflection={handleEditReflectionForDate}
                    isDiaryPrivacyEnabled={isDiaryPrivacyEnabled}
                    isDiaryUnlocked={isDiaryUnlocked}
                    onRequestDiaryUnlock={requestDiaryUnlock}
                    bottomPadding={isCompact ? 56 : 72}
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          {activeTab === 'today' && !isSelectedToday ? (
            <Animated.View
              pointerEvents="box-none"
              style={[
                styles.todayTemporalActions,
                { left: horizontalPadding, right: horizontalPadding },
                todayPageTransitionStyle,
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.todayTemporalButton,
                  styles.todayTemporalButtonPrimary,
                  styles.todayTemporalButtonFloating,
                ]}
                onPress={handleReturnToToday}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t.today.backToToday}
              >
                <Ionicons name="return-up-back" size={16} color="#ffffff" />
                <Text style={styles.todayTemporalButtonPrimaryText}>
                  {t.today.backToToday}
                </Text>
              </TouchableOpacity>
            </Animated.View>
          ) : null}
        </View>

        <View
          style={[styles.bottomBarContainer, dynamicStyles.bottomBarContainer]}
          importantForAccessibility={isFabOpen ? 'no-hide-descendants' : 'auto'}
        >
          <View
            style={[
              styles.bottomBar,
              dynamicStyles.bottomBar,
              isFabOpen && styles.bottomBarDimmed,
            ]}
          >
            <View style={[styles.tabGroup, dynamicStyles.tabGroup, dynamicStyles.tabGroupLeft]}>
              {[
                { key: 'today', label: t.tabs.today, icon: 'time-outline' },
                { key: 'calendar', label: t.tabs.calendar, icon: 'calendar-clear-outline' },
              ].map(renderTabButton)}
            </View>
            <View style={[styles.tabGroup, dynamicStyles.tabGroup, dynamicStyles.tabGroupRight]}>
              {[
                { key: 'discover', label: t.tabs.discover, icon: 'compass-outline' },
                { key: 'profile', label: t.tabs.profile, icon: 'person-outline' },
              ].map(renderTabButton)}
            </View>
          </View>

          <TouchableOpacity
            // O editor de tarefas cobre a tela inteira sem usar elevation no
            // wrapper (isso quebrava o scroll dele no Android), entao o FAB,
            // que tem elevation 12, ficaria desenhado por cima. Some com ele
            // enquanto a folha esta aberta.
            style={[
              styles.addButton,
              dynamicStyles.addButton,
              isFabOpen && styles.addButtonActive,
              (isHabitSheetOpen ||
                reflectionDateKey ||
                (activeTab === 'discover' && isNotesOpen)) && { opacity: 0 },
            ]}
            pointerEvents={
              isHabitSheetOpen ||
              reflectionDateKey ||
              (activeTab === 'discover' && isNotesOpen)
                ? 'none'
                : 'auto'
            }
            onPress={handleToggleFab}
            accessibilityRole="button"
            accessibilityLabel={isFabOpen ? t.common.closeAddMenu : t.common.openAddMenu}
            activeOpacity={0.85}
          >
            {isFabOpen && (
              <View
                pointerEvents="none"
                style={[
                  styles.addButtonBase,
                  {
                    width: fabBaseSize,
                    height: fabBaseSize,
                    borderRadius: fabBaseSize / 2,
                    top: (fabSize - fabBaseSize) / 2,
                    left: (fabSize - fabBaseSize) / 2,
                  },
                ]}
              />
            )}
            {isFabOpen && (
              <View
                pointerEvents="none"
                style={[
                  styles.addButtonHalo,
                  {
                    width: fabHaloSize,
                    height: fabHaloSize,
                    borderRadius: fabHaloSize / 2,
                    top: (fabSize - fabHaloSize) / 2,
                    left: (fabSize - fabHaloSize) / 2,
                  },
                ]}
              />
            )}
            <Ionicons
              name={isFabOpen ? 'close' : 'add'}
              size={fabIconSize}
              color={isFabOpen ? '#3c2ba7' : '#fff'}
            />
          </TouchableOpacity>
        </View>

        {isFabMenuMounted && !isHabitSheetOpen && !reflectionDateKey && (
          <AnimatedPressable
            style={[styles.overlay, { opacity: overlayOpacity }]}
            onPress={closeFabMenu}
            accessibilityRole="button"
            accessibilityLabel={t.common.closeAddMenu}
            pointerEvents="auto"
            accessibilityHint={t.common.closeAddMenuHint}
          >
          </AnimatedPressable>
        )}

        {isFabMenuMounted && !isHabitSheetOpen && !reflectionDateKey && (
          <Animated.View
            pointerEvents={isFabOpen ? 'auto' : 'none'}
            style={[
              styles.fabActionsContainer,
              {
                bottom: insets.bottom + fabSize / 2 + cardVerticalOffset,
                opacity: actionsOpacity,
                transform: [
                  { scale: actionsScale },
                  { translateY: actionsTranslateY },
                ],
              },
            ]}
            accessibilityViewIsModal
          >
            <View style={styles.fabActionsRow}>
              <TouchableOpacity
                style={[
                  styles.fabCard,
                  {
                    width: cardSize,
                    height: cardHeight,
                    borderRadius: cardBorderRadius,
                    marginHorizontal: cardSpacing / 2,
                    transform: [{ rotate: '-7deg' }],
                    borderWidth: isCompact ? 4 : 5,
                    borderColor: '#ffffff',
                  },
                ]}
                onPress={handleAddHabit}
                accessibilityRole="button"
                accessibilityLabel={t.fab.addHabit}
                activeOpacity={0.9}
              >
                <LinearGradient
                  colors={['#8B5CF6', '#C084FC']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[
                    styles.fabCardBackground,
                    {
                      borderRadius: cardBorderRadius,
                      paddingHorizontal: isCompact ? 14 : 18,
                      paddingVertical: isCompact ? 12 : 16,
                    },
                  ]}
                >
                  <View style={styles.fabCardContent}>
                    <Image
                      source={habitImage}
                      style={[
                        styles.fabCardIcon,
                        {
                          width: cardIconSize,
                          height: cardIconSize,
                          marginBottom: isCompact ? 8 : 10,
                        },
                      ]}
                      resizeMode="contain"
                      accessible
                      accessibilityLabel={t.fab.addHabit}
                    />
                    <Text
                      style={[
                        styles.fabCardTitle,
                        {
                          fontSize: isCompact ? 16 : 17,
                          lineHeight: isCompact ? 19 : 21,
                          marginBottom: isCompact ? 4 : 6,
                        },
                      ]}
                      numberOfLines={2}
                    >
                      {t.fab.addHabit}
                    </Text>
                    <Text
                      style={[
                        styles.fabCardSubtitle,
                        {
                          fontSize: isCompact ? 11 : 12,
                          lineHeight: isCompact ? 15 : 17,
                        },
                      ]}
                      numberOfLines={3}
                    >
                      {t.fab.addHabitDescription}
                    </Text>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.fabCard,
                  {
                    width: cardSize,
                    height: cardHeight,
                    borderRadius: cardBorderRadius,
                    marginHorizontal: cardSpacing / 2,
                    transform: [{ rotate: '7deg' }],
                    borderWidth: isCompact ? 4 : 5,
                    borderColor: '#ffffff',
                  },
                ]}
                onPress={handleAddReflection}
                accessibilityRole="button"
                accessibilityLabel={t.fab.addReflection}
                activeOpacity={0.9}
              >
                <LinearGradient
                  colors={['#F59E0B', '#FDE047']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[
                    styles.fabCardBackground,
                    {
                      borderRadius: cardBorderRadius,
                      paddingHorizontal: isCompact ? 14 : 18,
                      paddingVertical: isCompact ? 12 : 16,
                    },
                  ]}
                >
                  <View style={styles.fabCardContent}>
                    <Image
                      source={reflectionImage}
                      style={[
                        styles.fabCardIcon,
                        {
                          width: cardIconSize,
                          height: cardIconSize,
                          marginBottom: isCompact ? 8 : 10,
                        },
                      ]}
                      resizeMode="contain"
                      accessible
                      accessibilityLabel={t.fab.addReflectionIllustration}
                    />
                    <Text
                      style={[
                        styles.fabCardTitle,
                        styles.fabCardTextOnLight,
                        {
                          fontSize: isCompact ? 16 : 17,
                          lineHeight: isCompact ? 19 : 21,
                          marginBottom: isCompact ? 4 : 6,
                        },
                      ]}
                      numberOfLines={2}
                    >
                      {t.fab.addReflection}
                    </Text>
                    <Text
                      style={[
                        styles.fabCardSubtitle,
                        styles.fabCardTextOnLight,
                        {
                          fontSize: isCompact ? 11 : 12,
                          lineHeight: isCompact ? 15 : 17,
                        },
                      ]}
                      numberOfLines={3}
                    >
                      {t.fab.addReflectionDescription}
                    </Text>
                  </View>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </Animated.View>
        )}
      </View>
      {!isProfileTasksOpen ? (
        <UndoSnackbar
          message={pendingTaskDeletionMessage ?? pendingTaskArchiveMessage ??
            (undoRow ? (language === 'pt' ? 'Tarefa concluída' : 'Task completed') : null)}
          actionLabel={t.common.undo}
          onAction={
            pendingTaskDeletion ? handleUndoTaskDeletion : pendingTaskArchive ? handleUndoTaskArchive : () => {
              if (undoRow) handleCardToggle(undoRow);
              setLastFocusAction(null);
            }
          }
          bottom={insets.bottom + 112}
        />
      ) : null}
      {activeTab === 'discover' && isMetricsOpen && (
        <MetricsScreen
          language={language}
          config={userSettings.discoverMetrics}
          tasks={tasks}
          history={history}
          today={today}
          onChange={handleChangeMetrics}
          onBack={() => setIsMetricsOpen(false)}
          reduceMotion={prefersReducedMotion}
        />
      )}
      <NotesScreen
        visible={isNotesPageOpen}
        language={language}
        notes={notesForFeed}
        tasks={tasks}
        todayKey={todayKey}
        onSaveNote={handleSaveNote}
        onUnlockNotes={requestNotesUnlock}
        onToggleNoteProtection={handleToggleNoteProtection}
        onToggleNotePinned={handleToggleNotePinned}
        onDeleteNote={handleDeleteNote}
        onBack={() => { setIsNotesOpen(false); setNotesUnlocked(false); }}
        reduceMotion={prefersReducedMotion}
      />
      <TaskDetailModal
        tasks={tasks}
        language={language}
        visible={Boolean(activeTaskForSelectedDate)}
        task={activeTaskForSelectedDate}
        dateKey={selectedDateKey}
        onClose={closeTaskDetail}
        onToggleSubtask={handleToggleSubtask}
        onSaveNote={handleSaveNote}
        onUnlockNotes={requestNotesUnlock}
        onToggleNoteProtection={handleToggleNoteProtection}
        onDeleteNote={handleDeleteNote}
        onToggleCompletion={(taskId) => handleToggleTaskDayCompletion(taskId, selectedDateKey)}
        reduceMotion={prefersReducedMotion}
        onEdit={(taskId) => {
          const taskToEdit = tasks.find((task) => task.id === taskId);
          if (!taskToEdit) {
            return;
          }
          const editable = {
            ...taskToEdit,
            startDate: taskToEdit.date,
            subtasks: taskToEdit.subtasks ?? [],
          };
          openHabitSheet('edit', editable);
          closeTaskDetail();
        }}
      />
      <DayReportModal
        visible={!!reportDate}
        date={reportDate}
        tasks={reportTasks}
        onClose={() => setReportDate(null)}
        customImages={customMonthImages}
        language={language}
        mood={reportDate ? dayMoods[getDateKey(reportDate)] ?? null : null}
        moodAppearance={moodAppearance}
        onEditReflection={handleEditReflectionForDate}
        isDiaryPrivacyEnabled={isDiaryPrivacyEnabled}
        isDiaryUnlocked={isDiaryUnlocked}
        onRequestDiaryUnlock={requestDiaryUnlock}
        reduceMotion={prefersReducedMotion}
      />
      <ReflectionSheet
        visible={Boolean(reflectionDateKey)}
        dateKey={reflectionDateKey}
        mood={reflectionDateKey ? dayMoods[reflectionDateKey] ?? null : null}
        onSave={handleSaveDayMood}
        onClose={handleCloseReflection}
        language={language}
        moodAppearance={moodAppearance}
        onSetAppearance={handleSetMoodAppearance}
        isDiaryPrivacyEnabled={isDiaryPrivacyEnabled}
        isDiaryUnlocked={isDiaryUnlocked}
        onRequestDiaryUnlock={requestDiaryUnlock}
      />
      <FirstRunOnboarding
        visible={isOnboardingOpen}
        language={language}
        onCreateTask={handleCreateFromOnboarding}
        onSkip={handleSkipOnboarding}
      />
      <AddHabitSheet
        visible={isHabitSheetOpen}
        onClose={handleCloseCreateHabit}
        onCreate={(habit) => {
          handleCreateHabit(habit);
          handleCloseCreateHabit();
        }}
        onUpdate={(habit) => {
          if (habitSheetInitialTask) {
            handleUpdateHabit(habitSheetInitialTask.id, habit);
          }
          handleCloseCreateHabit();
        }}
        mode={habitSheetMode}
        initialHabit={habitSheetInitialTask}
        availableTagOptions={availableTagOptions}
        language={language}
        reduceMotion={prefersReducedMotion}
      />
      <SettingsSheet
        visible={isSettingsOpen}
        onClose={() => setSettingsOpen(false)}
        language={language}
        privateNotificationContent={userSettings.privateNotificationContent !== false}
        protectPrivateReflections={isDiaryPrivacyEnabled}
        isDiaryUnlocked={isDiaryUnlocked}
        onChangeLanguage={(key) => updateUserSettings({ language: key })}
        onChangePrivateNotificationContent={(value) =>
          updateUserSettings({ privateNotificationContent: value })
        }
        onChangeDiaryProtection={handleChangeDiaryProtection}
        onLockDiaryNow={handleLockDiaryNow}
        onCustomizeCalendar={() => setCustomizeCalendarOpen(true)}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onExportDiaryText={handleExportDiaryText}
      />
      <CustomizeCalendarModal
        visible={isCustomizeCalendarOpen}
        onClose={() => setCustomizeCalendarOpen(false)}
        customImages={customMonthImages}
        onUpdateImage={handleUpdateMonthImage}
        language={language}
        reduceMotion={prefersReducedMotion}
      />
      <ProfileTasksModal
        visible={isProfileTasksOpen}
        tasks={profileTasks}
        todayKey={todayKey}
        onClose={handleCloseProfileTasks}
        onSelectTask={(taskId) => setActiveProfileTaskId(taskId)}
        onDeleteSelected={handleDeleteProfileTasks}
        onArchiveSelected={handleArchiveProfileTasks}
        onUnarchiveSelected={handleUnarchiveProfileTasks}
        undoMessage={pendingTaskDeletionMessage}
        undoActionLabel={t.common.undo}
        onUndoDelete={handleUndoTaskDeletion}
        language={language}
      />
      <ProfileFilterSheet
        visible={isProfileFilterSheetOpen}
        activeTasks={profileActiveTasks}
        archivedTasks={profileArchivedTasks}
        selectedId={profileFilterId}
        onSelect={setProfileFilterId}
        onTogglePin={handleToggleProfileTaskPin}
        onClose={() => setProfileFilterSheetOpen(false)}
        language={language}
      />
      <ActivityTimelineModal
        visible={isActivityOpen}
        history={history}
        dayMoods={dayMoods}
        tasks={tasks}
        onClose={() => setActivityOpen(false)}
        onSelectReflection={handleSelectTimelineReflection}
        language={language}
      />
      <LocalSummaryModal
        key={isLocalSummaryOpen ? 'review' : 'closed'}
        visible={isLocalSummaryOpen}
        priorityId={focusPriorityForDate(focusPriority, todayKey)}
        onPriority={(id) => updateUserSettings({ focusPriority: id == null ? null : {
          id, start: todayKey, end: getDateKey(addDays(today, 6)),
        } })}
        onDay={(date) => {
          setLocalSummaryOpen(false);
          setSelectedDate(date);
          setSelectedTagFilter('all');
          updateUserSettings({ selectedTagFilter: 'all' });
          setTodayMode('all');
          handleChangeTab('today');
        }}
        tasks={tasks}
        dayMoods={dayMoods}
        referenceDate={today}
        language={language}
        onClose={() => setLocalSummaryOpen(false)}
      />
      <ProfileTaskDetailModal
        language={language}
        visible={isProfileTasksOpen && !!activeProfileTaskId}
        task={activeProfileTask}
        onClose={() => setActiveProfileTaskId(null)}
        onToggleLock={handleToggleProfileTaskLock}
        onToggleArchive={handleToggleProfileTaskArchive}
        onTogglePin={handleToggleProfileTaskPin}
        onDelete={handleDeleteProfileTask}
      />
    </View>
  );
}





export default function App() {
  useEffect(() => {
    const lockOrientation = async () => {
      try {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT);
      } catch {
        // Orientation lock best effort only
      }
    };

    void lockOrientation();
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    void Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.HIGH,
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }, []);

  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
          <ScheduleApp />
        </SafeAreaView>
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}
