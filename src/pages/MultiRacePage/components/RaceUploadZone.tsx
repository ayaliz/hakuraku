import React, { useCallback, useRef, useState } from "react";
import { Spinner } from "react-bootstrap";

interface RaceUploadZoneProps {
    onFilesSelected: (files: File[]) => void;
    isProcessing: boolean;
}

const RaceUploadZone: React.FC<RaceUploadZoneProps> = ({ onFilesSelected, isProcessing }) => {
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
    }, []);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
    }, []);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);

        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) {
            onFilesSelected(files);
        }
    }, [onFilesSelected]);

    const handleClick = useCallback(() => {
        fileInputRef.current?.click();
    }, []);

    const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (files.length > 0) {
            onFilesSelected(files);
        }
        // Reset input so the same file can be selected again
        e.target.value = "";
    }, [onFilesSelected]);

    return (
        <>
            <input
                ref={fileInputRef}
                type="file"
                accept=".json,.txt,application/json,text/plain"
                multiple
                className="ruz-file-input"
                onChange={handleFileChange}
            />
            <div
                className={`upload-zone${isDragOver ? " drag-over" : ""}`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={handleClick}
            >
                {isProcessing ? (
                    <>
                        <Spinner animation="border" variant="primary" />
                        <div className="upload-label upload-label--processing">
                            Processing files...
                        </div>
                    </>
                ) : (
                    <>
                        <div className="upload-icon" aria-hidden="true">
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="17 8 12 3 7 8" />
                                <line x1="12" y1="3" x2="12" y2="15" />
                            </svg>
                        </div>
                        <div className="upload-label">
                            Drop race JSON files here, or click to browse
                        </div>
                    </>
                )}
            </div>
        </>
    );
};

export default RaceUploadZone;
