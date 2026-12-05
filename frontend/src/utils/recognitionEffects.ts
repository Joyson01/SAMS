type RecognitionEffects = {
  kira: (x: number, y: number, options: { r: number; life: number; col: string }) => void;
};

let loading: Promise<RecognitionEffects | undefined> | undefined;
const effects = () => (window as Window & { SakugaFX?: RecognitionEffects }).SakugaFX;

export function loadRecognitionEffects() {
  if (effects()) return Promise.resolve(effects());
  if (!loading) {
    loading = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = import.meta.env.BASE_URL + 'sakuga/recognition-source.js';
      script.onload = () => resolve(effects());
      script.onerror = () => {
        script.remove();
        loading = undefined;
        resolve(undefined);
      };
      document.head.append(script);
    });
  }
  return loading;
}
