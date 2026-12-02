import type { Locale } from "./index";
const messages = {
  en: {
    INVALID_PDF: "This PDF is damaged, encrypted or unsupported.",
    INVALID_POSITION: "This position does not exist in the selected file.",
    PROGRESS_CONFLICT: "A newer reading position was saved on another device.",
    SESSION_CHANGED: "The signed-in account changed. Sign in again.",
    INVALID_CREDENTIALS: "Check your email and password.",
    INVALID_EMAIL: "Enter a valid email address.",
    INVALID_NAME: "Enter a display name between 2 and 80 characters.",
    INVALID_PASSWORD: "Check the password length and requirements.",
    INVALID_TOKEN: "This link is invalid or has expired. Request a new one.",
    INVALID_ORIGIN: "Open the library at its configured address and try again.",
    REGISTRATION_UNAVAILABLE:
      "This email is already registered. Sign in or reset your password.",
    EMAIL_UNVERIFIED: "Verify your email before signing in.",
    VALIDATION_ERROR: "Please check the values in the form.",
    EMAIL_UNAVAILABLE:
      "Email delivery is not configured. Contact the library operator.",
    CONFLICT: "This record conflicts with existing information.",
    RATE_LIMITED: "Too many attempts. Please wait and try again.",
    UNAUTHENTICATED: "Please sign in to continue.",
    FORBIDDEN: "You do not have permission to perform this action.",
    NOT_FOUND: "This record is no longer available.",
    verificationSent:
      "Check your email to verify your account before signing in.",
    verificationDeliveryFailed:
      "Your account was created. The verification email could not be sent. Try sending it again.",
    resend: "Resend verification email",
    resendSent: "If verification is needed, a new message has been sent.",
    generic: "We could not complete the request. Please try again.",
    avatarUrl: "Avatar image URL (HTTPS)",
    avatarHint: "Use an HTTPS address for an image you have permission to use.",
  },
  ru: {
    INVALID_PDF: "PDF повреждён, зашифрован или не поддерживается.",
    INVALID_POSITION: "В выбранном файле нет такой позиции.",
    PROGRESS_CONFLICT:
      "На другом устройстве сохранена более новая позиция чтения.",
    SESSION_CHANGED: "Аккаунт изменился. Войдите снова.",
    INVALID_CREDENTIALS: "Проверьте почту и пароль.",
    INVALID_EMAIL: "Введите корректный адрес электронной почты.",
    INVALID_NAME: "Укажите имя длиной от 2 до 80 символов.",
    INVALID_PASSWORD: "Проверьте длину пароля и требования к нему.",
    INVALID_TOKEN: "Ссылка недействительна или устарела. Запросите новую.",
    INVALID_ORIGIN:
      "Откройте библиотеку по её настроенному адресу и повторите попытку.",
    REGISTRATION_UNAVAILABLE:
      "Эта почта уже зарегистрирована. Войдите или восстановите пароль.",
    EMAIL_UNVERIFIED: "Подтвердите почту перед входом.",
    VALIDATION_ERROR: "Проверьте значения в форме.",
    EMAIL_UNAVAILABLE: "Отправка почты не настроена. Обратитесь к оператору.",
    CONFLICT: "Такая запись уже существует или конфликтует с данными.",
    RATE_LIMITED: "Слишком много попыток. Подождите и повторите.",
    UNAUTHENTICATED: "Войдите, чтобы продолжить.",
    FORBIDDEN: "У вас нет прав на это действие.",
    NOT_FOUND: "Эта запись больше недоступна.",
    verificationSent: "Подтвердите аккаунт по ссылке из письма перед входом.",
    verificationDeliveryFailed:
      "Аккаунт создан. Отправить письмо подтверждения не удалось. Запросите письмо ещё раз.",
    resend: "Повторить письмо подтверждения",
    resendSent: "Если подтверждение необходимо, новое письмо отправлено.",
    generic: "Не удалось выполнить запрос. Попробуйте снова.",
    avatarUrl: "URL аватара (HTTPS)",
    avatarHint:
      "Укажите HTTPS-адрес изображения, которое имеете право использовать.",
  },
  kk: {
    INVALID_PDF: "PDF бүлінген, шифрланған немесе қолдау көрсетілмейді.",
    INVALID_POSITION: "Таңдалған файлда мұндай орын жоқ.",
    PROGRESS_CONFLICT: "Басқа құрылғыда жаңарақ оқу орны сақталған.",
    SESSION_CHANGED: "Аккаунт өзгерді. Қайта кіріңіз.",
    INVALID_CREDENTIALS: "Пошта мен құпиясөзді тексеріңіз.",
    INVALID_EMAIL: "Электрондық поштаның жарамды мекенжайын енгізіңіз.",
    INVALID_NAME: "2–80 таңбадан тұратын атты енгізіңіз.",
    INVALID_PASSWORD:
      "Құпиясөздің ұзындығы мен оған қойылатын талаптарды тексеріңіз.",
    INVALID_TOKEN:
      "Сілтеме жарамсыз немесе мерзімі өткен. Жаңа сілтеме сұраңыз.",
    INVALID_ORIGIN:
      "Кітапхананы бапталған мекенжайы бойынша ашып, қайталап көріңіз.",
    REGISTRATION_UNAVAILABLE:
      "Бұл пошта тіркелген. Аккаунтқа кіріңіз немесе құпиясөзді қалпына келтіріңіз.",
    EMAIL_UNVERIFIED: "Кіру алдында поштаңызды растаңыз.",
    VALIDATION_ERROR: "Формадағы мәндерді тексеріңіз.",
    EMAIL_UNAVAILABLE: "Пошта жіберу бапталмаған. Операторға хабарласыңыз.",
    CONFLICT: "Бұл жазба бар немесе деректермен қайшы келеді.",
    RATE_LIMITED: "Тым көп әрекет жасалды. Күтіп, қайталап көріңіз.",
    UNAUTHENTICATED: "Жалғастыру үшін кіріңіз.",
    FORBIDDEN: "Бұл әрекетке рұқсатыңыз жоқ.",
    NOT_FOUND: "Бұл жазба енді қолжетімсіз.",
    verificationSent:
      "Кіру алдында поштадағы сілтеме арқылы аккаунтыңызды растаңыз.",
    verificationDeliveryFailed:
      "Аккаунт құрылды. Растау хатын жіберу мүмкін болмады. Хатты қайта жіберіп көріңіз.",
    resend: "Растау хатын қайта жіберу",
    resendSent: "Растау қажет болса, жаңа хат жіберілді.",
    generic: "Сұрауды орындау мүмкін болмады. Қайталап көріңіз.",
    avatarUrl: "Аватар суретінің URL мекенжайы (HTTPS)",
    avatarHint:
      "Пайдалануға рұқсатыңыз бар суреттің HTTPS мекенжайын көрсетіңіз.",
  },
};
export function errorMessage(locale: Locale, code?: string) {
  const d = messages[locale];
  return code && code in d ? d[code as keyof typeof d] : d.generic;
}
export const accountMessages = (locale: Locale) => messages[locale];
