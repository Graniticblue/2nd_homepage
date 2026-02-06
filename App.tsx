
import React, { useState, useCallback, useEffect } from 'react';
import { ImageUploader } from './components/ImageUploader';
import { LoadingSpinner } from './components/LoadingSpinner';
import { HistoryPanel } from './components/HistoryPanel';
import { generateRendering, retouchRendering, testConnection } from './services/geminiService';
import { SparklesIcon, DownloadIcon, RefreshIcon, CloseIcon, MagicWandIcon, ChevronLeftIcon, ChevronRightIcon, ZoomInIcon, TrashIcon, SettingsIcon, ShieldCheckIcon, AlertCircleIcon, CheckIcon } from './components/Icons';
import { Logo } from './components/Logo';
import JSZip from 'jszip';

// Fix: Use the predefined AIStudio interface to avoid declaration conflicts and modifier mismatches
declare global {
  interface AIStudio {
    hasSelectedApiKey: () => Promise<boolean>;
    openSelectKey: () => Promise<void>;
  }

  interface Window {
    aistudio: AIStudio;
  }
}

const App: React.FC = () => {
  const [styleRefImage, setStyleRefImage] = useState<string | null>(null);
  const [newSketchupImage, setNewSketchupImage] = useState<string | null>(null);
  const [textFeedback, setTextFeedback] = useState<string>('');
  
  const [history, setHistory] = useState<string[]>([]);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [retouchSourceImage, setRetouchSourceImage] = useState<string | null>(null);
  const [activeRetouchTarget, setActiveRetouchTarget] = useState<'source' | 'result' | null>(null);
  const [selectionError, setSelectionError] = useState<boolean>(false);
  const [checkedImages, setCheckedImages] = useState<string[]>([]);
  const [imageNames, setImageNames] = useState<Record<string, string>>({});
  
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRetouching, setIsRetouching] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [retouchPrompt, setRetouchPrompt] = useState<string>('');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<number>(1);

  // API Key Management States
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isApiConnected, setIsApiConnected] = useState<boolean | null>(null);
  const [isTestingApi, setIsTestingApi] = useState(false);

  // Initial API Check
  useEffect(() => {
    const checkApi = async () => {
      if (window.aistudio) {
        const hasKey = await window.aistudio.hasSelectedApiKey();
        if (hasKey) {
            const connected = await testConnection();
            setIsApiConnected(connected);
        } else {
            setIsApiConnected(false);
        }
      }
    };
    checkApi();
  }, []);

  const handleOpenApiKeyDialog = async () => {
    if (window.aistudio) {
      await window.aistudio.openSelectKey();
      // Assume success as per guidelines and test
      const connected = await testConnection();
      setIsApiConnected(connected);
    }
  };

  const handleTestApi = async () => {
    setIsTestingApi(true);
    const connected = await testConnection();
    setIsApiConnected(connected);
    setIsTestingApi(false);
  };

  // Keyboard navigation for Lightbox
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (lightboxIndex === null) return;
      if (e.key === 'Escape') setLightboxIndex(null);
      else if (e.key === 'ArrowLeft') setLightboxIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
      else if (e.key === 'ArrowRight') setLightboxIndex((prev) => (prev !== null && prev < history.length - 1 ? prev + 1 : prev));
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, history.length]);

  const handleGenerate = useCallback(async () => {
    if (!styleRefImage || !newSketchupImage) {
      setError('Please upload both a style reference and a SketchUp image.');
      return;
    }
    
    // Check API before proceed
    const hasKey = await window.aistudio.hasSelectedApiKey();
    if (!hasKey) {
        setIsSettingsOpen(true);
        setError('Please configure your API key first.');
        return;
    }

    setIsLoading(true);
    setLoadingMessage('Generating photorealistic rendering...');
    setError(null);
    
    setRetouchSourceImage(null);
    setSelectedImage(null);

    try {
      const result = await generateRendering(styleRefImage, newSketchupImage, textFeedback);
      setHistory(prev => [result, ...prev]);
      setSelectedImage(result);
      setCurrentStep(2);
    } catch (e: any) {
      console.error(e);
      if (e.message?.includes('entity was not found')) {
          setIsApiConnected(false);
          setError('API Key error. Please re-select your key.');
          setIsSettingsOpen(true);
      } else {
          setError(`Generation failed: ${e.message || 'Unknown error'}`);
      }
    } finally {
      setIsLoading(false);
    }
  }, [styleRefImage, newSketchupImage, textFeedback]);

  const handleRetouch = useCallback(async () => {
    let sourceToUse = activeRetouchTarget === 'result' ? selectedImage : retouchSourceImage;
    if (!retouchSourceImage) sourceToUse = selectedImage;

    if (!sourceToUse || !retouchPrompt.trim()) return;

    setIsRetouching(true);
    setLoadingMessage('Retouching image...');
    setError(null);

    try {
        const result = await retouchRendering(sourceToUse, retouchPrompt);
        setHistory(prev => [result, ...prev]);
        setSelectedImage(result);
        setRetouchPrompt(''); 
    } catch (e: any) {
        console.error(e);
        setError(`Retouch failed: ${e.message}`);
    } finally {
        setIsRetouching(false);
    }
  }, [selectedImage, retouchSourceImage, retouchPrompt, activeRetouchTarget]);

  const handleEditFromHistory = (image: string) => {
      setRetouchSourceImage(image);
      setSelectedImage(null);
      setActiveRetouchTarget('source'); 
      setLightboxIndex(null);
      setCurrentStep(2);
  };

  const downloadImage = (imageUrl: string, index?: number) => {
    if (!imageUrl) return;
    const link = document.createElement('a');
    link.href = imageUrl;
    const customName = imageNames[imageUrl];
    const filename = customName?.trim() || `Rendering-${Date.now()}`;
    link.download = `${filename}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
  const handleDownloadBatch = async () => {
    if (checkedImages.length === 0) return;
    setIsZipping(true);
    try {
        const zip = new JSZip();
        for (let i = 0; i < checkedImages.length; i++) {
             const url = checkedImages[i];
             const base64Data = url.split(',')[1];
             const fileName = imageNames[url] || `generated-${i+1}`;
             zip.file(`${fileName}.png`, base64Data, {base64: true});
        }
        const content = await zip.generateAsync({type: "blob"});
        const link = document.createElement('a');
        link.href = URL.createObjectURL(content);
        link.download = `renderings-${Date.now()}.zip`;
        link.click();
    } catch (e) {
        setError("Failed to create zip file.");
    } finally {
        setIsZipping(false);
    }
  };

  const handleToggleCheck = (image: string) => {
    setCheckedImages(prev => prev.includes(image) ? prev.filter(img => img !== image) : [...prev, image]);
  };
  
  const handleRenameImages = (newName: string) => {
    if (checkedImages.length === 0) return;
    setImageNames(prev => {
        const next = { ...prev };
        checkedImages.forEach(img => { next[img] = newName; });
        return next;
    });
  };

  const handleDeleteHistoryItem = (index: number) => {
    setHistory(prev => {
      const newHistory = [...prev];
      newHistory.splice(index, 1);
      return newHistory;
    });
  };

  const handleClearResult = () => {
    setSelectedImage(null);
    setRetouchSourceImage(null);
    setActiveRetouchTarget(null);
    setRetouchPrompt('');
  };
  
  const handleReset = () => {
    setStyleRefImage(null);
    setNewSketchupImage(null);
    setTextFeedback('');
    handleClearResult(); 
    setHistory([]);
    setCheckedImages([]);
    setImageNames({});
    setCurrentStep(1);
  };

  const SectionHeader = ({ title }: { title: string }) => (
      <div className="mb-3">
          <h2 className="text-[24px] font-bold text-slate-800 tracking-tight">{title}</h2>
      </div>
  );

  const renderImagePane = (type: 'source' | 'result', image: string | null, label: string) => {
    const isSplitView = !!retouchSourceImage;
    const isTarget = isSplitView && activeRetouchTarget === type;
    return (
       <div onClick={() => image && isSplitView && setActiveRetouchTarget(type)} className={`flex-1 flex flex-col min-h-0 ${image && isSplitView ? 'cursor-pointer' : ''}`}>
          <label className="text-[14px] font-bold text-slate-500 uppercase tracking-wide mb-1.5 ml-1 self-start">{label}</label>
          <div className={`relative flex-1 w-full flex items-center justify-center bg-slate-50 border border-slate-300 rounded-[8px] overflow-hidden transition-all duration-200
             ${isTarget ? 'ring-2 ring-blue-500 ring-offset-2 bg-blue-50/30' : 'hover:border-blue-300'}
             ${!image ? 'border-dashed' : ''}
          `}>
            {image ? (
                <div className="relative group w-full h-full flex items-center justify-center">
                    <img src={image} alt={label} className="max-h-full max-w-full object-contain shadow-sm" />
                    <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4 backdrop-blur-sm">
                        <button onClick={(e) => { e.stopPropagation(); const idx = history.findIndex(img => img === image); if (idx !== -1) setLightboxIndex(idx); }} className="bg-white text-slate-800 p-2 rounded-xl hover:bg-blue-50 shadow-lg"><ZoomInIcon className="w-5 h-5" /></button>
                    </div>
                </div>
            ) : (
                <div className="text-slate-300 text-sm flex flex-col items-center">
                    <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-3"><MagicWandIcon className="h-6 w-6 opacity-30" /></div>
                    <p>Waiting for result...</p>
                </div>
            )}
          </div>
       </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F5F7F9] text-slate-800 font-sans p-4 md:p-8">
      <div className="max-w-screen-2xl mx-auto relative">
        <Logo />
        <header className="flex flex-col items-center mb-10 mt-2 relative">
          <h1 className="text-[36px] font-bold text-slate-800">Sketch To Render AI</h1>
          <p className="text-slate-500 text-[18px] mt-1">투시/조감도 자동생성</p>
          
          <button 
            onClick={() => setIsSettingsOpen(true)}
            className="absolute top-0 right-32 p-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-full shadow-sm transition-all group"
            title="API Settings"
          >
            <SettingsIcon className="w-6 h-6 text-slate-600 group-hover:rotate-45 transition-transform duration-300" />
          </button>
        </header>

        {/* Step Progress Box */}
        <div className="bg-white rounded-[8px] shadow-lg mb-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-4 py-6 px-6">
                    <div className="w-full h-1 bg-blue-600 mb-3 rounded-full"></div>
                    <p className="text-blue-600 font-bold text-[14px] mb-1">Step 1</p>
                    <h3 className="text-slate-800 font-bold text-[14px]">렌더링 세팅 입력</h3>
                </div>
                <div className="lg:col-span-4 py-6 px-6">
                    <div className={`w-full h-1 mb-3 rounded-full ${currentStep >= 2 ? 'bg-indigo-600' : 'bg-slate-200'}`}></div>
                    <p className={`font-bold text-[14px] mb-1 ${currentStep >= 2 ? 'text-indigo-600' : 'text-slate-400'}`}>Step 2</p>
                    <h3 className={`font-bold text-[14px] ${currentStep >= 2 ? 'text-slate-800' : 'text-slate-400'}`}>이미지 편집/조정</h3>
                </div>
                <div className="lg:col-span-4 py-6 px-6">
                    <div className={`w-full h-1 mb-3 rounded-full ${currentStep >= 3 ? 'bg-teal-600' : 'bg-slate-200'}`}></div>
                    <p className={`font-bold text-[14px] mb-1 ${currentStep >= 3 ? 'text-teal-600' : 'text-slate-400'}`}>Step 3</p>
                    <h3 className={`font-bold text-[14px] ${currentStep >= 3 ? 'text-slate-800' : 'text-slate-400'}`}>이미지 선별/추출</h3>
                </div>
            </div>
        </div>

        {/* Main Content Area */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-4 flex flex-col gap-6">
              <div className="bg-white p-5 rounded-[8px] shadow-md flex-grow">
                  <SectionHeader title="렌더링 세팅" />
                  <div className="space-y-4">
                    <ImageUploader label="레퍼런스 이미지" onImageUpload={setStyleRefImage} currentImage={styleRefImage} />
                    <ImageUploader label="스케치업 모델뷰" onImageUpload={setNewSketchupImage} currentImage={newSketchupImage} />
                  </div>
              </div>
              <div className="bg-white p-5 rounded-[8px] shadow-md">
                  <SectionHeader title="렌더링 실행" />
                  <textarea value={textFeedback} onChange={(e) => setTextFeedback(e.target.value)} placeholder="추가지침 입력..." className="w-full h-32 p-3 bg-white border border-slate-300 rounded-[8px] text-sm mb-4 resize-none" />
                  <button onClick={handleGenerate} disabled={isLoading} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold h-11 rounded-[8px] flex items-center justify-center gap-2">
                    {isLoading ? <LoadingSpinner /> : '이미지 생성'}
                  </button>
              </div>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-6">
              <div className="bg-white p-5 rounded-[8px] shadow-md flex-grow flex flex-col relative">
                <SectionHeader title="이미지 생성" />
                <div className="flex-grow flex flex-col gap-4 relative min-h-0">
                    {(isLoading || isRetouching) && (
                        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-white/90 backdrop-blur-sm rounded-[8px]">
                            <LoadingSpinner className="h-8 w-8 text-blue-600 mb-3" />
                            <p className="text-slate-600 font-medium">{loadingMessage}</p>
                        </div>
                    )}
                    {retouchSourceImage ? (
                        <>{renderImagePane('source', retouchSourceImage, 'Original')}{renderImagePane('result', selectedImage, 'Result')}</>
                    ) : (
                        renderImagePane('result', selectedImage, 'Result')
                    )}
                </div>
              </div>
              <div className="bg-white p-5 rounded-[8px] shadow-md">
                  <SectionHeader title="이미지 리터치" />
                  <textarea value={retouchPrompt} onChange={(e) => setRetouchPrompt(e.target.value)} placeholder="수정 프롬프트..." className="w-full h-24 p-3 bg-white border border-slate-300 rounded-[8px] text-sm mb-4 resize-none" />
                  <div className="flex gap-2">
                      <button onClick={handleRetouch} disabled={isRetouching || !retouchPrompt.trim()} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold h-11 rounded-[8px]">이미지 편집</button>
                      <button onClick={handleClearResult} className="px-4 border border-slate-300 rounded-[8px]">Clear</button>
                  </div>
              </div>
          </div>

          <div className="lg:col-span-3 flex flex-col gap-6">
             <div className="bg-white p-5 rounded-[8px] shadow-md flex-grow">
                 <SectionHeader title="이미지 선별" />
                 <HistoryPanel
                    images={history}
                    selectedImage={selectedImage}
                    checkedImages={checkedImages}
                    imageNames={imageNames}
                    onSelectImage={handleEditFromHistory} 
                    onToggleCheck={handleToggleCheck}
                    onZoomImage={(idx) => setLightboxIndex(idx)}
                    onDeleteImage={handleDeleteHistoryItem}
                    onDownloadBatch={handleDownloadBatch}
                    onDownloadImage={downloadImage}
                    onRenameImages={handleRenameImages}
                    isDownloading={isZipping}
                />
            </div>
          </div>
        </div>

        {/* API Settings Modal */}
        {isSettingsOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4" onClick={() => setIsSettingsOpen(false)}>
            <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200" onClick={e => e.stopPropagation()}>
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-600 rounded-xl text-white">
                    <ShieldCheckIcon className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-800 leading-tight">API Key Management</h2>
                    <p className="text-xs text-slate-500">Securely connect to Gemini AI</p>
                  </div>
                </div>
                <button onClick={() => setIsSettingsOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <CloseIcon className="w-5 h-5 text-slate-400" />
                </button>
              </div>

              <div className="p-8 space-y-6">
                <div className="flex flex-col items-center text-center p-6 bg-slate-50 rounded-2xl border border-slate-200 border-dashed">
                  {isApiConnected === true ? (
                    <div className="animate-in zoom-in">
                      <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-3 mx-auto">
                        <CheckIcon className="w-8 h-8" />
                      </div>
                      <p className="text-green-700 font-bold">API 연결 성공</p>
                      <p className="text-xs text-slate-500 mt-1">시스템 사용이 가능합니다.</p>
                    </div>
                  ) : isApiConnected === false ? (
                    <div className="animate-in zoom-in">
                      <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-3 mx-auto">
                        <AlertCircleIcon className="w-8 h-8" />
                      </div>
                      <p className="text-red-700 font-bold">연결 끊김</p>
                      <p className="text-xs text-slate-500 mt-1">API 키를 선택하거나 테스트해 주세요.</p>
                    </div>
                  ) : (
                    <div>
                      <div className="w-16 h-16 bg-slate-200 text-slate-400 rounded-full flex items-center justify-center mb-3 mx-auto">
                        <RefreshIcon className="w-8 h-8" />
                      </div>
                      <p className="text-slate-600 font-medium">상태 확인 중...</p>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <button 
                    onClick={handleOpenApiKeyDialog}
                    className="w-full h-12 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
                  >
                    API 키 선택/변경
                  </button>
                  <button 
                    onClick={handleTestApi}
                    disabled={isTestingApi}
                    className="w-full h-12 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    {isTestingApi ? <LoadingSpinner className="w-5 h-5" /> : '연결 테스트'}
                  </button>
                </div>

                <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100">
                  <p className="text-[11px] text-blue-700 leading-relaxed text-center">
                    API 키는 로컬 환경에서 암호화되어 관리되며, 유료 프로젝트(Billing)가 활성화된 프로젝트의 키를 선택해야 합니다.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Lightbox Modal */}
        {lightboxIndex !== null && history[lightboxIndex] && (
            <div className="fixed inset-0 bg-slate-900/95 z-[200] flex items-center justify-center backdrop-blur-sm" onClick={() => setLightboxIndex(null)}>
                <div className="absolute top-6 right-6 flex gap-3">
                    <button className="p-3 bg-black/60 text-white rounded-xl" onClick={(e) => { e.stopPropagation(); downloadImage(history[lightboxIndex]!, lightboxIndex); }}><DownloadIcon className="h-5 w-5" /></button>
                    <button className="p-3 bg-black/60 text-white rounded-xl" onClick={() => setLightboxIndex(null)}><CloseIcon className="h-5 w-5" /></button>
                </div>
                <img src={history[lightboxIndex]} alt="Zoom" className="max-w-[90vw] max-h-[85vh] object-contain rounded-xl shadow-2xl" onClick={e => e.stopPropagation()} />
            </div>
        )}

        {error && (
            <div className="fixed bottom-6 left-1/2 transform -translate-x-1/2 bg-red-600 text-white px-6 py-3 rounded-full shadow-2xl z-[300] flex items-center gap-4 animate-in slide-in-from-bottom-4">
              <span className="font-bold">{error}</span>
              <button onClick={() => setError(null)} className="p-1 hover:bg-white/20 rounded-full"><CloseIcon className="h-4 w-4" /></button>
            </div>
        )}

        <footer className="text-center mt-12 pb-8 text-slate-400 text-xs">
            <p className="font-medium">USUN AX Lab | AI-Powered Architectural Solutions</p>
        </footer>
      </div>
    </div>
  );
};

export default App;
