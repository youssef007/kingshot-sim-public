import React, { useState, useRef, useEffect } from "react";
import { HelpCircle, X, ChevronLeft, ChevronRight } from "lucide-react";

export default function HelpButton({ title, steps }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const modalRef = useRef(null);

  if (!steps || steps.length === 0) return null;

  const handleNext = () => {
    if (current < steps.length - 1) setCurrent(current + 1);
  };

  const handlePrev = () => {
    if (current > 0) setCurrent(current - 1);
  };

  // Close modal when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (open && modalRef.current && !modalRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  return (
    <div className="inline-block ml-3 relative">
      {/* help icon */}
      <button
        onClick={() => setOpen(true)}
        className="text-blue-600 hover:text-blue-800 flex items-center bg-gray-50 rounded-full p-1.5"
        title={title}
      >

        <HelpCircle className="w-4 h-4 text-gray-800 inline mr-1" color="#374151"/>
      </button>

      {/* modal */}
      {open && (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
          <div
            ref={modalRef}
            className="bg-white rounded-2xl shadow-xl max-w-2xl w-full mx-4 relative p-6"
          >
            <button
              onClick={() => setOpen(false)}
              className="absolute top-3 right-3 text-gray-500 hover:text-red-600 bg-gray-50 rounded-full p-2"
            >
              <X className="w-6 h-6 text-gray-600" color="#374151"/>
            </button>

            <h2 className="text-xl font-semibold mb-4">{title}</h2>

            <div className="flex flex-col items-center gap-4">
              {/* Caption first */}
              <p className="text-gray-700 text-center text-base sm:text-lg font-medium">
                {steps[current].caption}
              </p>

              {/* Larger image */}
              <img
                src={steps[current].img}
                alt={`Step ${current + 1}`}
                className="rounded-xl shadow-md border w-[90%] sm:w-[80%] max-h-[75vh] object-contain"
              />

              {/* Navigation buttons */}
              <div className="flex items-center justify-between w-full mt-4">
                <button
                  onClick={handlePrev}
                  disabled={current === 0}
                  className={`flex items-center gap-1 px-4 py-2 rounded-lg font-semibold ${
                    current === 0
                      ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                      : "bg-blue-500 text-white hover:bg-blue-600"
                  }`}
                >
                  <ChevronLeft className="w-5 h-5" /> Previous
                </button>

                <span className="text-gray-600 font-medium">
                  Step {current + 1} of {steps.length}
                </span>

                <button
                  onClick={handleNext}
                  disabled={current === steps.length - 1}
                  className={`flex items-center gap-1 px-4 py-2 rounded-lg font-semibold ${
                    current === steps.length - 1
                      ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                      : "bg-blue-500 text-white hover:bg-blue-600"
                  }`}
                >
                  Next <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
